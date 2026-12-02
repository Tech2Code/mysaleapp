-- One definition of "this order needs the admin's action", used by the admin orders list (period filter that
-- must never hide such orders, the "Needs action" queue) and by the sidebar badge. TS twin: adminActionNeeded()
-- in src/features/orders/action-needed.ts. Exposed as a computed column: orders?needs_action=is.true
--
-- Needs action =
--   * cancelled with a paid/submitted payment (refund still to send)
--   * payment submitted (verify it)
--   * new order whose payment is not simply "waiting for the customer" (pending status, payment not pending/failed)
--   * confirmed / packed (to pack & ship)
--   * a return request waiting for a decision or for the goods (requested / approved)
--   * a recorded cash return whose refund has not been sent yet (payment still 'paid', not an exchange)
create or replace function public.needs_action(o public.orders)
returns boolean
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select
    case
      when o.status::text = 'cancelled' then o.payment_status::text in ('paid', 'submitted')
      when o.payment_status::text = 'submitted' then true
      when o.status::text = 'pending' then o.payment_status::text not in ('pending', 'failed')
      when o.status::text in ('confirmed', 'packed') then true
      else false
    end
    or exists (
      select 1 from public.return_requests rr
      where rr.order_id = o.id and rr.status in ('requested', 'approved')
    )
    or (
      o.payment_status::text = 'paid'
      and exists (
        select 1 from public.order_returns r
        where r.order_id = o.id and r.refunded = false and r.resolution_type::text <> 'exchange'
      )
    );
$$;

revoke all on function public.needs_action(public.orders) from public, anon;
grant execute on function public.needs_action(public.orders) to authenticated;
