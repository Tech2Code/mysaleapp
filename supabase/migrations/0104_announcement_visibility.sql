-- 0104: announcement banner on/off switch + which page groups show it (Admin -> Settings -> Shop profile).
-- Defaults keep today's text visible, on every group except the checkout flow. Safe to re-run.
alter table public.store_settings
  add column if not exists announcement_enabled boolean not null default true,
  add column if not exists announcement_pages text[] not null default array['home','products','cart','account','info']::text[];

do $$ begin
  alter table public.store_settings
    add constraint store_settings_announcement_pages_valid
    check (announcement_pages <@ array['home','products','cart','account','info','checkout']::text[]);
exception when duplicate_object then null; end $$;
