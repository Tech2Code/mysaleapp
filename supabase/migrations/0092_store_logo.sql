-- Owner-uploaded brand logo (favicon, Apple/PWA icons, share image, header mark).
-- NULL = keep the built-in generated glyph. Files live in the existing public `product-images` bucket under `brand/`
-- (admin-only write policies from 0001 already cover it).
alter table public.store_settings
  add column if not exists logo_url text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'store_settings_logo_url_check'
      and conrelid = 'public.store_settings'::regclass
  ) then
    alter table public.store_settings
      add constraint store_settings_logo_url_check
      check (logo_url is null or (char_length(logo_url) <= 300 and logo_url ~ '^https://.+/product-images/brand/[0-9a-f-]{36}\.webp$'));
  end if;
end $$;
