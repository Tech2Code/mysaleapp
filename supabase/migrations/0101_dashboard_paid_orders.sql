-- Dashboard "Orders" now counts PAID orders (the same set as revenue), so Revenue, Orders and Average order describe one thing
-- and revenue / orders is exactly the average order. Unpaid orders are reported separately as `unpaid` (open, awaiting payment).
-- Body is identical to 0079 except: buckets.orders, current/previous.orders + .paid use has_rev, new current.unpaid, `counts` and prev.is_paid_order dropped (unused).

create or replace function public.dashboard_stats(
  p_start timestamptz, p_end timestamptz, p_prev_start timestamptz, p_prev_end timestamptz, p_bucket text
)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_fmt text;
  v_result jsonb;
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;
  if p_bucket is null or p_bucket not in ('day', 'month') then raise exception 'BAD_BUCKET'; end if;
  v_fmt := case when p_bucket = 'month' then 'YYYY-MM' else 'YYYY-MM-DD' end;

  with cur as (
    select o.id, o.status, o.payment_status, o.items, o.created_at, o.discount_amount, o.payment_amount, o.total, o.subtotal, n.net,
           (o.status <> 'cancelled' and (o.payment_status = 'paid' or (o.payment_status = 'refunded' and n.net > 0))) as has_rev,
           (o.status <> 'cancelled' and o.payment_status = 'paid') as is_paid_order,
           (o.status <> 'cancelled' and o.payment_status in ('pending', 'submitted', 'failed')) as is_unpaid
    from public.orders o
    cross join lateral (
      select greatest(coalesce(nullif(o.payment_amount, 0), o.total, o.subtotal) - coalesce(o.refunded_amount, 0), 0) as net
    ) n
    where o.created_at >= p_start and o.created_at < p_end
  ),
  prev as (
    select (o.status <> 'cancelled' and (o.payment_status = 'paid' or (o.payment_status = 'refunded' and n.net > 0))) as has_rev,
           n.net
    from public.orders o
    cross join lateral (
      select greatest(coalesce(nullif(o.payment_amount, 0), o.total, o.subtotal) - coalesce(o.refunded_amount, 0), 0) as net
    ) n
    where p_prev_start is not null and o.created_at >= p_prev_start and o.created_at < p_prev_end
  ),
  buckets as (
    select to_char(c.created_at at time zone 'Asia/Kolkata', v_fmt) as k,
           coalesce(sum(c.net) filter (where c.has_rev), 0) as revenue,
           count(*) filter (where c.has_rev) as orders,
           count(*) filter (where c.has_rev) as paid_orders
    from cur c group by 1
  ),
  order_gross as (
    select c.id as order_id,
           coalesce(sum((e ->> 'price')::numeric * (e ->> 'quantity')::int), 0) as items_gross,
           coalesce(nullif(c.payment_amount, 0), c.total, c.subtotal) as paid_amt,
           coalesce(c.discount_amount, 0) as discount_amt
    from cur c, jsonb_array_elements(c.items) e
    where c.is_paid_order
    group by c.id, c.payment_amount, c.total, c.subtotal, c.discount_amount
  ),
  order_lines as (
    select c.id as order_id,
           e ->> 'productId' as pid,
           coalesce(nullif(btrim(coalesce(e ->> 'variantId', '')), ''), '') as vid,
           min(e ->> 'name') as name,
           min(e ->> 'image') as image,
           sum((e ->> 'quantity')::int) as qty,
           max((e ->> 'price')::numeric) as unit_price,
           og.items_gross,
           least(greatest(og.items_gross - og.discount_amt, 0), og.paid_amt) as items_net
    from cur c
    join order_gross og on og.order_id = c.id,
         jsonb_array_elements(c.items) e
    group by c.id, e ->> 'productId', coalesce(nullif(btrim(coalesce(e ->> 'variantId', '')), ''), ''), og.items_gross, og.discount_amt, og.paid_amt
  ),
  returned_per_order as (
    select ret.order_id,
           r ->> 'productId' as pid,
           coalesce(nullif(btrim(coalesce(r ->> 'variantId', '')), ''), '') as vid,
           sum((r ->> 'quantity')::int) as qty
    from public.order_returns ret
    join cur c on c.id = ret.order_id and c.is_paid_order,
         jsonb_array_elements(ret.items) r
    where coalesce(ret.resolution_type, 'refund') <> 'exchange'
    group by ret.order_id, r ->> 'productId', coalesce(nullif(btrim(coalesce(r ->> 'variantId', '')), ''), '')
  ),
  net_lines as (
    select ol.pid,
           ol.name,
           ol.image,
           greatest(ol.qty - coalesce(rp.qty, 0), 0) as kept_qty,
           case
             when ol.items_gross > 0 then
               round(
                 greatest(ol.qty - coalesce(rp.qty, 0), 0)
                 * ol.unit_price
                 * (ol.items_net / ol.items_gross),
                 2
               )
             else 0
           end as kept_rev
    from order_lines ol
    left join returned_per_order rp on rp.order_id = ol.order_id and rp.pid = ol.pid and rp.vid = ol.vid
  ),
  top as (
    select nl.pid,
           min(nl.name) as name,
           min(nl.image) as image,
           sum(nl.kept_qty) as qty,
           round(sum(nl.kept_rev), 2) as rev
    from net_lines nl
    group by nl.pid
    having sum(nl.kept_qty) > 0
    order by 5 desc, nl.pid
    limit 20
  )
  select jsonb_build_object(
    'buckets', coalesce((select jsonb_agg(jsonb_build_object('key', k, 'revenue', revenue, 'orders', orders, 'paidOrders', paid_orders)) from buckets), '[]'::jsonb),
    'current', jsonb_build_object(
      'revenue', coalesce((select sum(net) from cur where has_rev), 0),
      'orders', (select count(*) from cur where has_rev),
      'paid', (select count(*) from cur where has_rev),
      'unpaid', (select count(*) from cur where is_unpaid)
    ),
    'previous', jsonb_build_object(
      'revenue', coalesce((select sum(net) from prev where has_rev), 0),
      'orders', (select count(*) from prev where has_rev),
      'paid', (select count(*) from prev where has_rev)
    ),
    'byStatus', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from cur group by 1) s), '{}'::jsonb),
    'topProducts', coalesce((
      select jsonb_agg(jsonb_build_object('productId', pid, 'name', name, 'image', image, 'quantity', qty, 'revenue', rev) order by rev desc, pid)
      from top
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end $$;

revoke all on function public.dashboard_stats(timestamptz, timestamptz, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.dashboard_stats(timestamptz, timestamptz, timestamptz, timestamptz, text) to authenticated;
