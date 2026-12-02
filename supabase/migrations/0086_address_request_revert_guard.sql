-- =====================================================================
-- 0086: address change requests, two hardening fixes
--  1. The admin can revert an order confirmed -> pending. The customer can then edit the address directly, so an
--     open request would be stale ("waiting" forever): close it (rejected, with a note the customer sees).
--  2. decide_address_change: explicit not-found guards after the row locks (a missing row would otherwise
--     compare NULL and slip through).
-- =====================================================================
create or replace function public.guard_address_requests()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.status::text = old.status::text then return new; end if;

  if new.status::text = 'cancelled' then
    update public.address_change_requests
    set status = 'rejected', admin_note = 'The order was cancelled.', decided_at = now()
    where order_id = new.id and status = 'requested';
  elsif old.status::text = 'confirmed' and new.status::text = 'pending' then
    update public.address_change_requests
    set status = 'rejected', admin_note = 'The order went back to pending, so you can edit the address directly.', decided_at = now()
    where order_id = new.id and status = 'requested';
  elsif old.status::text = 'confirmed' and new.status::text in ('packed', 'shipped', 'delivered')
        and exists (select 1 from public.address_change_requests r where r.order_id = new.id and r.status = 'requested') then
    raise exception 'ADDRESS_REQUEST_OPEN' using errcode = 'P0001';
  end if;
  return new;
end $$;

revoke all on function public.guard_address_requests() from public, anon, authenticated;

create or replace function public.decide_address_change(p_request_id uuid, p_approve boolean, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_order_id uuid;
  v_order    public.orders;
  v_req      public.address_change_requests;
  v_note     text := nullif(left(btrim(coalesce(p_note, '')), 300), '');
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;

  select r.order_id into v_order_id from public.address_change_requests r where r.id = p_request_id;
  if not found then raise exception 'REQUEST_NOT_OPEN'; end if;

  -- lock order: order row first, then the request
  select * into v_order from public.orders where id = v_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  select * into v_req from public.address_change_requests where id = p_request_id for update;
  if not found or v_req.status <> 'requested' then raise exception 'REQUEST_NOT_OPEN'; end if;

  if p_approve then
    if v_order.status::text <> 'confirmed' then raise exception 'NOT_EDITABLE'; end if;
    -- delivery_updated_at is left alone: it means "the customer edited the address" (0085)
    update public.orders
    set customer_name = v_req.customer_name, phone = v_req.phone, address = v_req.address,
        city = v_req.city, pincode = v_req.pincode, note = v_req.note
    where id = v_order.id;
  elsif v_note is null then
    raise exception 'NOTE_REQUIRED';
  end if;

  update public.address_change_requests
  set status = case when p_approve then 'approved' else 'rejected' end,
      admin_note = v_note,
      decided_at = now()
  where id = p_request_id;

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.decide_address_change(uuid, boolean, text) from public, anon;
grant execute on function public.decide_address_change(uuid, boolean, text) to authenticated;
