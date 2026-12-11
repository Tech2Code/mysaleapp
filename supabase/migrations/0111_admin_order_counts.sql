-- 0111: one round trip for the status and payment badge counts of the admin orders list (was 12 separate count queries
-- on every filter click). Same rules as the old per-badge filters in src/features/orders/admin-queries.ts.
create or replace function public.admin_order_counts(p_start timestamptz default null, p_end timestamptz default null)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;

  select jsonb_build_object(
    'status', coalesce((select jsonb_object_agg(s.status, s.n) from (
                select o.status::text as status, count(*) as n
                from public.orders o
                where (p_start is null or o.created_at >= p_start) and (p_end is null or o.created_at < p_end)
                group by 1) s), '{}'::jsonb),
    'payment', jsonb_build_object(
      'submitted',  count(*) filter (where o.payment_status = 'submitted' and o.status::text <> 'cancelled'),
      'failed',     count(*) filter (where o.payment_status = 'failed'    and o.status::text <> 'cancelled'),
      'pending',    count(*) filter (where o.payment_status = 'pending'   and o.status::text <> 'cancelled'),
      'paid',       count(*) filter (where o.payment_status = 'paid'),
      'refund-due', count(*) filter (where o.status::text = 'cancelled' and o.payment_status in ('paid', 'submitted')),
      'refunded',   count(*) filter (where o.payment_status = 'refunded')
    )
  ) into v_result
  from public.orders o
  where (p_start is null or o.created_at >= p_start) and (p_end is null or o.created_at < p_end);

  return v_result;
end $$;

revoke all on function public.admin_order_counts(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_order_counts(timestamptz, timestamptz) to authenticated;
