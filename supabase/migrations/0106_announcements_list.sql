-- 0106: several announcement banners, each with its own text, on/off switch and pages (Admin -> Settings -> Announcements).
-- store_settings.announcements = jsonb array of {id, text, pages[], enabled}; the first enabled one matching the current page is shown.
-- The single-banner columns (announcement, announcement_enabled, announcement_pages) are copied in once and are no longer read. Safe to re-run.
alter table public.store_settings
  add column if not exists announcements jsonb not null default '[]'::jsonb;

do $$ begin
  alter table public.store_settings
    add constraint store_settings_announcements_array check (jsonb_typeof(announcements) = 'array' and jsonb_array_length(announcements) <= 5);
exception when duplicate_object then null; end $$;

update public.store_settings
  set announcements = jsonb_build_array(jsonb_build_object(
    'id', 'legacy',
    'text', announcement,
    'pages', to_jsonb(announcement_pages),
    'enabled', announcement_enabled))
  where announcements = '[]'::jsonb and announcement is not null and btrim(announcement) <> '';
