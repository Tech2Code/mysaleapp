-- One round trip instead of two conditional UPDATEs from the order actions: fills the signed-in customer's profile
-- name and phone only where they are still empty. Never overwrites a value the customer already saved.
create or replace function public.fill_profile_if_empty(p_name text, p_phone text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.profiles
     set full_name = coalesce(full_name, nullif(btrim(p_name), '')),
         phone     = coalesce(phone, nullif(btrim(p_phone), ''))
   where id = auth.uid()
     and (full_name is null or phone is null);
$$;

revoke all on function public.fill_profile_if_empty(text, text) from public, anon;
grant execute on function public.fill_profile_if_empty(text, text) to authenticated;
