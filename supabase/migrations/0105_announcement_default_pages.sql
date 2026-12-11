-- 0105: the announcement banner defaults to browsing pages only (home, products, info pages), not the cart/checkout flow or account pages.
-- Only rewrites the row if the owner never changed the 0104 default. Safe to re-run.
alter table public.store_settings
  alter column announcement_pages set default array['home','products','info']::text[];

update public.store_settings
  set announcement_pages = array['home','products','info']::text[]
  where announcement_pages = array['home','products','cart','account','info']::text[];
