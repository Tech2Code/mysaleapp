-- 0110: public, price-only view of the history from 0107 (no MRP, no other columns). Returns the changes inside the
-- last p_days days plus the one entry in force when that window began, so a chart can start at the right price.
-- p_variant_id null = the product's own (lowest in-stock) price; otherwise that variant's price. Active products only.
create or replace function public.get_product_price_history(p_product_id uuid, p_variant_id text default null, p_days int default 90)
returns table (changed_at timestamptz, price numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with src as (
    select h.changed_at,
      case when p_variant_id is null then h.price
           else (select (v ->> 'price')::numeric from jsonb_array_elements(h.variant_prices) v where v ->> 'id' = p_variant_id limit 1)
      end as price
    from public.product_price_history h
    join public.products p on p.id = h.product_id and p.is_active
    where h.product_id = p_product_id
  ),
  win as (select now() - make_interval(days => greatest(1, least(coalesce(p_days, 90), 365))) as since)
  select s.changed_at, s.price from src s, win
  where s.price is not null and s.changed_at >= win.since
  union all
  (select s.changed_at, s.price from src s, win
   where s.price is not null and s.changed_at < win.since order by s.changed_at desc limit 1)
  order by 1
$$;

revoke all on function public.get_product_price_history(uuid, text, int) from public;
grant execute on function public.get_product_price_history(uuid, text, int) to anon, authenticated;
