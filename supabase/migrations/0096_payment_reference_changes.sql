-- Customer changes a submitted payment reference (UTR): keep a visible trail and a hard limit.
-- * `payment_submitted_at` is again the time of the LATEST reference (what the customer and admin see as "sent").
-- * `payment_window_started_at` is when the 72h verification window began (first submit, or the first submit after an admin
--   rejection). Re-editing the reference never moves it, so editing cannot renew the window (0094 did that with payment_submitted_at).
-- * `payment_reference_history` lists every reference this customer replaced while the payment was still unverified
--   ({reference, submittedAt, changedAt}), so the admin can see that it was changed, when, and what the old one was.
-- * At most 3 changes per window (REFERENCE_CHANGE_LIMIT); frequency is further limited by the `submit-payment` rate limit.

alter table public.orders
  add column if not exists payment_window_started_at timestamptz,
  add column if not exists payment_reference_history jsonb not null default '[]'::jsonb;

alter table public.orders drop constraint if exists orders_payment_reference_history_check;
alter table public.orders add constraint orders_payment_reference_history_check
  check (jsonb_typeof(payment_reference_history) = 'array' and jsonb_array_length(payment_reference_history) <= 10);

create or replace function public.submit_payment(p_code text, p_phone_last4 text, p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order  public.orders;
  v_id     uuid;
  v_state  text;
  v_ref    text := upper(btrim(coalesce(p_reference, '')));
  v_edit   boolean;
  v_hist   jsonb;
  v_window timestamptz;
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

  v_edit := v_order.payment_status = 'submitted';

  -- Only the signed-in owner of an account order may update an already-submitted UTR before admin verifies it.
  if v_edit and not (v_order.user_id is not null and auth.uid() = v_order.user_id) then
    raise exception 'ALREADY_SUBMITTED';
  end if;

  if exists (
    select 1 from public.orders o
    where upper(o.payment_reference) = v_ref and o.id <> v_order.id
      and o.payment_status in ('submitted', 'paid')
  ) then
    raise exception 'DUPLICATE_REFERENCE';
  end if;

  if v_edit then
    -- same reference again: nothing to record
    if upper(coalesce(v_order.payment_reference, '')) = v_ref then
      return jsonb_build_object('ok', true, 'unchanged', true);
    end if;
    v_hist := coalesce(v_order.payment_reference_history, '[]'::jsonb);
    if jsonb_array_length(v_hist) >= 3 then raise exception 'REFERENCE_CHANGE_LIMIT'; end if;
    v_hist := v_hist || jsonb_build_object(
      'reference', v_order.payment_reference,
      'submittedAt', v_order.payment_submitted_at,
      'changedAt', now()
    );
    v_window := coalesce(v_order.payment_window_started_at, v_order.payment_submitted_at, now());
  else
    -- first submit, or the first one after an admin rejection: a fresh window and a fresh change count
    v_hist := '[]'::jsonb;
    v_window := now();
  end if;

  begin
    update public.orders
    set payment_reference = v_ref,
        payment_method = 'upi',
        payment_status = 'submitted',
        payment_submitted_at = now(),
        payment_window_started_at = v_window,
        payment_reference_history = v_hist,
        payment_note = null
    where id = v_order.id;
  exception when unique_violation then
    raise exception 'DUPLICATE_REFERENCE';
  end;

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.submit_payment(text, text, text) from public;
grant execute on function public.submit_payment(text, text, text) to anon, authenticated;

-- The 72h verification window counts from payment_window_started_at (falls back for rows submitted before this migration).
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
          and coalesce(o.payment_window_started_at, o.payment_submitted_at, o.updated_at, o.created_at) < now() - make_interval(hours => v_submitted_hours))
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
