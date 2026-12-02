-- =====================================================================
-- 0087: at most 3 address change requests per order (every request counts: open, approved, rejected and
-- withdrawn, so withdrawing and re-sending can't be used to nag the shop).
-- TS twin: ADDRESS_CHANGE_REQUEST_LIMIT in src/features/orders/address-change.ts (keep both in step).
-- Body identical to 0084 apart from the limit check. The order row is locked first, so the count can't race.
-- =====================================================================
create or replace function public.request_address_change(p_code text, p_customer jsonb, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_order   public.orders;
  v_name    text := btrim(p_customer ->> 'name');
  v_phone   text := regexp_replace(coalesce(p_customer ->> 'phone', ''), '\D', '', 'g');
  v_address text := btrim(p_customer ->> 'address');
  v_city    text := btrim(p_customer ->> 'city');
  v_pincode text := btrim(p_customer ->> 'pincode');
  v_note    text := nullif(btrim(coalesce(p_customer ->> 'note', '')), '');
  v_reason  text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
  v_id      uuid;
begin
  if auth.uid() is null then raise exception 'ORDER_NOT_FOUND'; end if;
  if length(v_phone) = 12 and left(v_phone, 2) = '91' then v_phone := right(v_phone, 10); end if;
  if length(v_phone) = 11 and left(v_phone, 1) = '0'  then v_phone := right(v_phone, 10); end if;

  if v_name is null or char_length(v_name) not between 2 and 80 then raise exception 'INVALID_NAME'; end if;
  if v_phone !~ '^[6-9][0-9]{9}$' then raise exception 'INVALID_PHONE'; end if;
  if v_address is null or char_length(v_address) not between 5 and 300 then raise exception 'INVALID_ADDRESS'; end if;
  if v_city is null or char_length(v_city) not between 2 and 60 then raise exception 'INVALID_CITY'; end if;
  if v_pincode !~ '^[1-9][0-9]{5}$' then raise exception 'INVALID_PINCODE'; end if;
  if v_note is not null and char_length(v_note) > 500 then raise exception 'INVALID_NOTE'; end if;

  select * into v_order from public.orders
  where order_code = upper(btrim(coalesce(p_code, ''))) and user_id = auth.uid()
  for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.status::text <> 'confirmed' then raise exception 'NOT_REQUESTABLE'; end if;

  if v_order.customer_name = v_name and v_order.phone = v_phone and v_order.address = v_address
     and v_order.city = v_city and v_order.pincode = v_pincode
     and coalesce(v_order.note, '') = coalesce(v_note, '') then
    raise exception 'NO_CHANGE';
  end if;

  if exists (select 1 from public.address_change_requests r where r.order_id = v_order.id and r.status = 'requested') then
    raise exception 'REQUEST_ALREADY_OPEN';
  end if;

  if (select count(*) from public.address_change_requests r where r.order_id = v_order.id) >= 3 then
    raise exception 'REQUEST_LIMIT_REACHED';
  end if;

  insert into public.address_change_requests (order_id, customer_name, phone, address, city, pincode, note, reason)
  values (v_order.id, v_name, v_phone, v_address, v_city, v_pincode, v_note, v_reason)
  returning id into v_id;

  return jsonb_build_object('id', v_id);
end $$;

revoke all on function public.request_address_change(text, jsonb, text) from public, anon;
grant execute on function public.request_address_change(text, jsonb, text) to authenticated;
