-- 0107: price history per product. A trigger logs the price / compare-at price / per-variant prices whenever they
-- change (stock-only updates, e.g. an order decrementing variant stock, are ignored). Admin-read only for now.
create table if not exists public.product_price_history (
  id bigint generated always as identity primary key,
  product_id uuid not null references public.products (id) on delete cascade,
  price numeric(10,2) not null,
  compare_at_price numeric(10,2),
  variant_prices jsonb not null default '[]'::jsonb,
  changed_at timestamptz not null default now(),
  constraint product_price_history_variants_array check (jsonb_typeof(variant_prices) = 'array')
);
create index if not exists product_price_history_product_idx on public.product_price_history (product_id, changed_at desc);

alter table public.product_price_history enable row level security;
drop policy if exists product_price_history_admin_read on public.product_price_history;
create policy product_price_history_admin_read on public.product_price_history for select to authenticated using (public.is_admin());
revoke all on public.product_price_history from anon, authenticated;
grant select on public.product_price_history to authenticated;

-- Only id/label/price/compareAtPrice of each variant, so stock or sku edits never look like a price change.
create or replace function public.product_variant_prices(p_variants jsonb)
returns jsonb
language sql immutable
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', v ->> 'id', 'label', v ->> 'label', 'price', v -> 'price', 'compareAtPrice', v -> 'compareAtPrice')), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(p_variants) = 'array' then p_variants else '[]'::jsonb end) v
$$;

create or replace function public.log_product_price_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare vp jsonb := public.product_variant_prices(new.variants);
begin
  if tg_op = 'UPDATE'
     and old.price = new.price
     and old.compare_at_price is not distinct from new.compare_at_price
     and public.product_variant_prices(old.variants) = vp then
    return new;
  end if;
  insert into public.product_price_history (product_id, price, compare_at_price, variant_prices)
  values (new.id, new.price, new.compare_at_price, vp);
  return new;
end $$;
revoke all on function public.log_product_price_change() from public, anon, authenticated;

drop trigger if exists products_price_history on public.products;
create trigger products_price_history after insert or update on public.products
  for each row execute function public.log_product_price_change();

-- Starting point for products that already exist.
insert into public.product_price_history (product_id, price, compare_at_price, variant_prices, changed_at)
select p.id, p.price, p.compare_at_price, public.product_variant_prices(p.variants), p.created_at
from public.products p
where not exists (select 1 from public.product_price_history h where h.product_id = p.id);
