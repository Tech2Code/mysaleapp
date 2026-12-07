-- Payment audit, round 2.
-- 1. submit_payment: an owner re-editing a still-`submitted` UTR keeps the ORIGINAL submitted time, so editing the UTR again and again
--    cannot renew the 72h verification window (0093) and hold stock forever. A fresh submit after an admin rejection still starts a new window.
-- 2. confirm_gateway_payment: a payment is only attached to an order whose stored gateway order id equals the paid one
--    (the order code in a webhook payload is not proof on its own). A different id is stored for the admin as GATEWAY_MISMATCH.

-- ---------------------------------------------------------------------
-- 1. submit_payment keeps the first submitted time while still submitted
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
        payment_submitted_at = case when v_order.payment_status = 'submitted'
                                    then coalesce(v_order.payment_submitted_at, now())
                                    else now() end,
        payment_note = null
    where id = v_order.id;
  exception when unique_violation then
    raise exception 'DUPLICATE_REFERENCE';
  end;

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.submit_payment(text, text, text) from public;
grant execute on function public.submit_payment(text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. confirm_gateway_payment: gateway order id must match the order's own
-- ---------------------------------------------------------------------
alter table public.unreconciled_payments drop constraint if exists unreconciled_payments_reason_check;
alter table public.unreconciled_payments add constraint unreconciled_payments_reason_check
  check (reason in ('ALREADY_PAID', 'AMOUNT_MISMATCH', 'DUPLICATE_REFERENCE', 'ORDER_NOT_FOUND', 'INVALID_REFERENCE', 'GATEWAY_MISMATCH'));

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

  -- The code in a payload is not proof: the paid gateway order must be the one this order opened.
  if v_gid is not null and v_order.gateway_order_id is not null and v_order.gateway_order_id <> v_gid then
    raise exception 'GATEWAY_MISMATCH';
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
