-- 0099: owner-editable home page headline (Admin -> Settings -> Shop profile).
-- NULL means "use the built-in default headline". Comma-separated clauses; the 2nd one is highlighted. Safe to re-run.
alter table public.store_settings
  add column if not exists hero_headline text;

do $$ begin
  alter table public.store_settings
    add constraint store_settings_hero_headline_len check (hero_headline is null or char_length(hero_headline) between 5 and 80);
exception when duplicate_object then null; end $$;
