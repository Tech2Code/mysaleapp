-- 0097: category popularity from real orders. Returns only per-category order counts (no customer data) so the
-- public storefront can rank collections by how often they were bought in the last p_days days.
create or replace function public.category_order_counts(p_days int default 30)
returns table (category_id uuid, orders bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.category_id, count(distinct o.id) as orders
  from public.orders o
  cross join lateral jsonb_array_elements(o.items) e
  join public.products p on p.id = (e ->> 'productId')::uuid
  where o.created_at >= now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
    and o.payment_status = 'paid'
    and o.status::text <> 'cancelled'
    and p.category_id is not null
  group by p.category_id
$$;

revoke all on function public.category_order_counts(int) from public;
grant execute on function public.category_order_counts(int) to anon, authenticated;
