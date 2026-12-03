-- 0088: the rate_limits table can no longer grow without bound.
--  check_rate_limit() is callable by `anon` (guests need it) with any 32-hex key, so a script could insert millions of rows.
--  Before: expired rows were only deleted after 1 hour, 1000 at a time, in 5% of calls.
--  Now:    (1) expired rows go after 15 minutes (the longest window is 10 minutes), up to 2000 per cleanup, using an index;
--          (2) above ~500,000 rows a key that is not yet recorded is not stored (the call is allowed): existing keys keep
--              counting, so a known abuser stays limited and the disk never fills. Scopes and limits are unchanged from 0084.

create index if not exists rate_limits_window_start_idx on public.rate_limits (window_start);

create or replace function public.check_rate_limit(p_scope text, p_key text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_max     int;
  v_window  int;
  v_key     text;
  v_hits    int;
  v_rows    real;
begin
  select l.max_hits, l.window_seconds into v_max, v_window
  from (values
    ('track-order',     20, 600),
    ('submit-payment',  20, 600),
    ('gateway-payment', 20, 600),
    ('update-delivery', 20, 600),
    ('address-change',  20, 600),
    ('cancel-order',    20, 600),
    ('request-return',  20, 600),
    ('withdraw-return', 20, 600),
    ('place-order',     15, 600),
    ('create-order-ip', 40, 600),
    ('login',           10, 600),
    ('pincode',         60, 600),
    ('password-reset',   5, 600)
  ) as l(scope, max_hits, window_seconds)
  where l.scope = p_scope;

  if v_max is null then return true; end if;
  if p_key is null or p_key !~ '^[0-9a-f]{32}$' then return true; end if;

  v_key := p_scope || ':' || p_key;

  if random() < 0.05 then
    delete from public.rate_limits
    where ctid in (select ctid from public.rate_limits where window_start < now() - interval '15 minutes' limit 2000);
  end if;

  select c.reltuples into v_rows from pg_class c where c.oid = 'public.rate_limits'::regclass;
  if coalesce(v_rows, 0) > 500000
     and not exists (select 1 from public.rate_limits where key = v_key) then
    return true;
  end if;

  insert into public.rate_limits as r (key, window_start, hits)
  values (v_key, now(), 1)
  on conflict (key) do update
    set window_start = case when r.window_start < now() - make_interval(secs => v_window) then now() else r.window_start end,
        hits         = case when r.window_start < now() - make_interval(secs => v_window) then 1 else r.hits + 1 end
  returning hits into v_hits;

  return v_hits <= v_max;
end;
$$;

revoke all on function public.check_rate_limit(text, text) from public;
grant execute on function public.check_rate_limit(text, text) to anon, authenticated;
