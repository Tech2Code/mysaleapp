-- Payment-flow audit fixes.
-- 1. A customer-submitted UTR is never verified by the bank, so `submitted` orders now expire after 72h of no admin decision
--    (they used to hold stock forever). The order is cancelled like any unpaid one; admin can still mark a cancelled+submitted
--    payment paid so a real payment can be refunded.
-- 2. Gateway failures no longer renew the unpaid-expiry window (only an admin rejection does).
-- 3. Duplicate-UTR races (unique index) surface as DUPLICATE_REFERENCE instead of a raw 23505.
-- 4. confirm/record gateway RPCs refuse a call that carries neither an order code nor a gateway order id.
-- 5. `unreconciled_payments`: money the webhook could not attach to an order (second capture, amount mismatch...) is stored
--    for the admin instead of living only in the server log.

-- ---------------------------------------------------------------------
-- 1. Expiry of unverified submitted payments (72h)
-- ---------------------------------------------------------------------
create or replace function public.expire_unpaid_orders()
returns int
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_hours            int;
  v_submitted_hours  constant int := 72;
  v_ids              uuid[];
  v_count            int;
begin
  select unpaid_order_expiry_hours into v_hours from public.store_settings limit 1;
  if coalesce(v_hours, 0) <= 0 then return 0; end if;

  select coalesce(array_agg(x.id), '{}') into v_ids from (
    select o.id from public.orders o
    where o.status = 'pending'
      and (
        (o.payment_status in ('pending', 'failed')
          and greatest(o.created_at, coalesce(o.updated_at, o.created_at)) < now() - make_interval(hours => v_hours))
        or
        (o.payment_status = 'submitted'
          and coalesce(o.payment_submitted_at, o.updated_at, o.created_at) < now() - make_interval(hours => v_submitted_hours))
      )
    order by o.id
    for update skip locked
  ) x;
  if cardinality(v_ids) = 0 then return 0; end if;

  perform p.id from public.products p
  where p.id in (
    select (e ->> 'productId')::uuid from public.orders o, jsonb_array_elements(o.items) e where o.id = any (v_ids)
  )
  order by p.id for update;

  update public.orders
  set status = 'cancelled',
      cancel_reason = case when payment_status = 'submitted'
                           then 'Payment could not be verified in time'
                           else 'Payment not received in time' end,
      cancelled_by = 'system',
      cancelled_at = now()
  where id = any (v_ids)
    and status = 'pending' and payment_status in ('pending', 'failed', 'submitted');
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke all on function public.expire_unpaid_orders() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. A failed gateway attempt on an unpaid order must not renew updated_at (= the expiry window)
-- ---------------------------------------------------------------------
create or replace function public.touch_orders_updated_at()
returns trigger language plpgsql as $$
declare
  v_ignored text[] := array['updated_at', 'customer_name', 'phone', 'address', 'city', 'pincode', 'note',
                            'delivery_updated_at', 'payment_gateway', 'gateway_order_id'];
begin
  -- unpaid -> failed (gateway failure webhook): not a reason to hold stock for another full window
  if old.payment_status in ('pending', 'failed') and new.payment_status = 'failed' then
    v_ignored := v_ignored || array['payment_status', 'payment_note'];
  end if;
  if (to_jsonb(new) - v_ignored) is not distinct from (to_jsonb(old) - v_ignored) then
    new.updated_at = old.updated_at;
  else
    new.updated_at = now();
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 3. submit_payment: concurrent duplicate UTR -> DUPLICATE_REFERENCE
-- ---------------------------------------------------------------------
create or replace function public.submit_payment(p_code text, p_phone_last4 text, p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_id    uuid;
  v_state text;
  v_ref   text := upper(btrim(coalesce(p_reference, '')));
begin
  if v_ref !~ '^[A-Z0-9]{8,35}$' then raise exception 'INVALID_REFERENCE'; end if;

  select g.res_id, g.res_state into v_id, v_state from public.find_order_for_guest(p_code, p_phone_last4) g;
  if v_state = 'locked' then return jsonb_build_object('ok', false, 'error', 'TOO_MANY_ATTEMPTS'); end if;
  if v_state <> 'ok' then return jsonb_build_object('ok', false, 'error', 'ORDER_NOT_FOUND'); end if;

  select * into v_order from public.orders where id = v_id for update;

  if v_order.user_id is not null and auth.uid() is distinct from v_order.user_id then
    return jsonb_build_object('ok', false, 'error', 'ORDER_NOT_FOUND');
  end if;
  if v_order.status = 'cancelled' then raise exception 'ORDER_CANCELLED'; end if;
  if v_order.payment_status in ('paid', 'refunded') then raise exception 'ALREADY_PAID'; end if;

  -- Only the signed-in owner of an account order may update an already-submitted UTR before admin verifies it.
  if v_order.payment_status = 'submitted'
     and not (v_order.user_id is not null and auth.uid() = v_order.user_id) then
    raise exception 'ALREADY_SUBMITTED';
  end if;

  if exists (
    select 1 from public.orders o
    where upper(o.payment_reference) = v_ref and o.id <> v_order.id
      and o.payment_status in ('submitted', 'paid')
  ) then
    raise exception 'DUPLICATE_REFERENCE';
  end if;

  begin
    update public.orders
    set payment_reference = v_ref,
        payment_method = 'upi',
        payment_status = 'submitted',
        payment_submitted_at = now(),
        payment_note = null
    where id = v_order.id;
  exception when unique_violation then
    -- two orders submitted the same UTR at the same instant: the unique index let only one through
    raise exception 'DUPLICATE_REFERENCE';
  end;

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.submit_payment(text, text, text) from public;
grant execute on function public.submit_payment(text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Gateway RPCs: need an order code or a gateway order id
-- ---------------------------------------------------------------------
create or replace function public.confirm_gateway_payment(
  p_code              text,
  p_gateway           text,
  p_gateway_order_id  text,
  p_payment_reference text,
  p_amount            numeric,
  p_method            text default 'upi'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order  public.orders;
  v_code   text := nullif(upper(btrim(coalesce(p_code, ''))), '');
  v_gw     text := lower(btrim(coalesce(p_gateway, '')));
  v_gid    text := nullif(btrim(coalesce(p_gateway_order_id, '')), '');
  v_ref    text := btrim(coalesce(p_payment_reference, ''));
  v_method text := lower(btrim(coalesce(p_method, 'upi')));
  v_amt    numeric(10,2);
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if v_gw not in ('razorpay', 'cashfree', 'phonepe', 'stripe') then
    raise exception 'GATEWAY_UNAVAILABLE';
  end if;
  if v_ref !~ '^[A-Za-z0-9_-]{8,64}$' then
    raise exception 'INVALID_REFERENCE';
  end if;
  if v_code is null and v_gid is null then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if v_code is not null then
    select * into v_order
    from public.orders
    where order_code = v_code
    for update;
  else
    select * into v_order
    from public.orders
    where payment_gateway = v_gw
      and gateway_order_id = v_gid
    for update;
  end if;

  if not found then raise exception 'ORDER_NOT_FOUND'; end if;

  -- Idempotent retry / duplicate webhook delivery
  if v_order.payment_status in ('paid', 'refunded') then
    if v_order.payment_reference = v_ref then
      return jsonb_build_object(
        'ok', true,
        'alreadyPaid', true,
        'orderCode', v_order.order_code,
        'confirmed', v_order.status <> 'cancelled',
        'refundDue', v_order.status = 'cancelled'
      );
    end if;
    raise exception 'ALREADY_PAID';
  end if;

  if p_amount is null or abs(v_order.total - round(p_amount, 2)) > 0.01 then
    raise exception 'AMOUNT_MISMATCH';
  end if;

  if exists (
    select 1 from public.orders o
    where upper(o.payment_reference) = upper(v_ref)
      and o.id <> v_order.id
      and o.payment_status in ('submitted', 'paid')
  ) then
    raise exception 'DUPLICATE_REFERENCE';
  end if;

  v_amt := round(p_amount, 2);

  begin
    update public.orders
    set payment_status       = 'paid',
        payment_method       = case when v_method in ('upi', 'bank_transfer', 'card', 'cash', 'other') then v_method else 'other' end,
        payment_gateway      = v_gw,
        gateway_order_id     = coalesce(v_gid, v_order.gateway_order_id),
        payment_reference    = v_ref,
        payment_amount       = v_amt,
        payment_paid_at      = coalesce(v_order.payment_paid_at, now()),
        payment_submitted_at = coalesce(v_order.payment_submitted_at, now()),
        payment_note         = null,
        status               = case when v_order.status = 'pending' then 'confirmed'::public.order_status else v_order.status end
    where id = v_order.id;
  exception when unique_violation then
    raise exception 'DUPLICATE_REFERENCE';
  end;

  return jsonb_build_object(
    'ok', true,
    'alreadyPaid', false,
    'orderCode', v_order.order_code,
    'confirmed', v_order.status <> 'cancelled',
    'refundDue', v_order.status = 'cancelled'
  );
end $$;

revoke all on function public.confirm_gateway_payment(text, text, text, text, numeric, text) from public, anon, authenticated;
grant execute on function public.confirm_gateway_payment(text, text, text, text, numeric, text) to service_role;

create or replace function public.record_gateway_failure(
  p_code             text,
  p_gateway          text,
  p_gateway_order_id text default null,
  p_note             text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_code  text := nullif(upper(btrim(coalesce(p_code, ''))), '');
  v_gw    text := lower(btrim(coalesce(p_gateway, '')));
  v_gid   text := nullif(btrim(coalesce(p_gateway_order_id, '')), '');
  v_note  text := coalesce(nullif(left(btrim(coalesce(p_note, '')), 300), ''), 'Online payment could not be completed. Please try again.');
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if v_code is null and v_gid is null then
    return jsonb_build_object('ok', false, 'error', 'ORDER_NOT_FOUND');
  end if;

  if v_code is not null then
    select * into v_order
    from public.orders
    where order_code = v_code
    for update;
  else
    select * into v_order
    from public.orders
    where payment_gateway = v_gw
      and gateway_order_id = v_gid
    for update;
  end if;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'ORDER_NOT_FOUND');
  end if;

  -- Ignore delayed failure webhooks from an earlier gateway session after a newer retry was started
  if v_order.gateway_order_id is not null and v_gid is not null and v_order.gateway_order_id <> v_gid then
    return jsonb_build_object('ok', true, 'ignored', true);
  end if;

  if v_order.status = 'pending' and v_order.payment_status in ('pending', 'failed') then
    update public.orders
    set payment_status = 'failed',
        payment_note = v_note
    where id = v_order.id;
  end if;

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.record_gateway_failure(text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_gateway_failure(text, text, text, text) to service_role;

-- ---------------------------------------------------------------------
-- 5. Unreconciled payments: money taken that the webhook could not attach to an order
-- ---------------------------------------------------------------------
create table if not exists public.unreconciled_payments (
  id                 uuid primary key default gen_random_uuid(),
  created_at         timestamptz not null default now(),
  provider           text not null check (char_length(provider) <= 20),
  reason             text not null check (reason in ('ALREADY_PAID', 'AMOUNT_MISMATCH', 'DUPLICATE_REFERENCE', 'ORDER_NOT_FOUND', 'INVALID_REFERENCE')),
  order_code         text check (order_code is null or char_length(order_code) <= 40),
  gateway_order_id   text check (gateway_order_id is null or char_length(gateway_order_id) <= 80),
  payment_reference  text not null check (char_length(payment_reference) <= 80),
  amount             numeric(12,2),
  resolved_at        timestamptz,
  resolved_note      text check (resolved_note is null or char_length(resolved_note) <= 300)
);
-- one row per gateway payment (a re-delivered webhook must not add another)
create unique index if not exists unreconciled_payments_ref_uniq on public.unreconciled_payments (provider, payment_reference);
create index if not exists unreconciled_payments_open_idx on public.unreconciled_payments (created_at desc) where resolved_at is null;

alter table public.unreconciled_payments enable row level security;
drop policy if exists "unreconciled admin read" on public.unreconciled_payments;
create policy "unreconciled admin read" on public.unreconciled_payments for select to authenticated using (public.is_admin());
revoke all on public.unreconciled_payments from public, anon, authenticated;
grant select on public.unreconciled_payments to authenticated;

create or replace function public.log_unreconciled_payment(
  p_provider text, p_reason text, p_order_code text, p_gateway_order_id text, p_payment_reference text, p_amount numeric
)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  insert into public.unreconciled_payments (provider, reason, order_code, gateway_order_id, payment_reference, amount)
  values (
    left(lower(btrim(coalesce(p_provider, ''))), 20),
    p_reason,
    nullif(left(upper(btrim(coalesce(p_order_code, ''))), 40), ''),
    nullif(left(btrim(coalesce(p_gateway_order_id, '')), 80), ''),
    left(btrim(coalesce(p_payment_reference, '')), 80),
    p_amount
  )
  on conflict (provider, payment_reference) do nothing;
end $$;

revoke all on function public.log_unreconciled_payment(text, text, text, text, text, numeric) from public, anon, authenticated;
grant execute on function public.log_unreconciled_payment(text, text, text, text, text, numeric) to service_role;

create or replace function public.resolve_unreconciled_payment(p_id uuid, p_note text default null)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;
  update public.unreconciled_payments
  set resolved_at = now(), resolved_note = nullif(left(btrim(coalesce(p_note, '')), 300), '')
  where id = p_id and resolved_at is null;
  if not found then raise exception 'NOT_FOUND'; end if;
end $$;

revoke all on function public.resolve_unreconciled_payment(uuid, text) from public, anon;
grant execute on function public.resolve_unreconciled_payment(uuid, text) to authenticated;
