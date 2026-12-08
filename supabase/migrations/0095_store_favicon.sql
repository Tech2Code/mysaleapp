-- Optional owner-uploaded favicon (browser tab icon). NULL = the tab icon is made from the logo (or the default files).
-- Same storage rules as logo_url (0092): public `product-images` bucket, `brand/` folder, admin-only writes.
alter table public.store_settings
  add column if not exists favicon_url text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'store_settings_favicon_url_check'
      and conrelid = 'public.store_settings'::regclass
  ) then
    alter table public.store_settings
      add constraint store_settings_favicon_url_check
      check (favicon_url is null or (char_length(favicon_url) <= 300 and favicon_url ~ '^https://.+/product-images/brand/[0-9a-f-]{36}\.webp$'));
  end if;
end $$;
