-- =====================================================================
-- 0085: orders.delivery_updated_at means "the CUSTOMER edited the address" (the admin order page says
-- "Customer updated this on ..."). decide_address_change (0084) also set it when the ADMIN approved a request,
-- so the admin saw their own action as a customer edit. Approvals are recorded in address_change_requests
-- (shown as "Address changes" history), so approving no longer touches the column.
-- Body identical to 0084 apart from that one assignment.
-- =====================================================================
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
  select * into v_req from public.address_change_requests where id = p_request_id for update;
  if v_req.status <> 'requested' then raise exception 'REQUEST_NOT_OPEN'; end if;

  if p_approve then
    if v_order.status::text <> 'confirmed' then raise exception 'NOT_EDITABLE'; end if;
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

-- Clean up orders already marked "customer updated" by an admin approval (same transaction => same timestamp).
update public.orders o
set delivery_updated_at = null
where o.delivery_updated_at is not null
  -- delivered / cancelled orders are frozen by the lock_finished_orders trigger
  and o.status::text not in ('delivered', 'cancelled')
  and exists (
    select 1 from public.address_change_requests r
    where r.order_id = o.id and r.status = 'approved' and r.decided_at = o.delivery_updated_at
  );
