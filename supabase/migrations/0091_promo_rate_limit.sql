-- 0091: promo validation had its own tiny limit: every shopper shared ONE global bucket of 20 checks per 10 min (the 'track-order' scope),
-- so coupons failed with "Too many attempts" after a few uses across the whole shop. Now: 'promo-check' = per caller, 'promo-global' = whole-shop brute-force cap.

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
    ('promo-check',     30, 600),
    ('promo-global',   600, 600),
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
    -- Flooded table: count every unseen key in one shared bucket (generous, but a flood can no longer switch limits off).
    v_key := p_scope || ':overflow';
    v_max := greatest(100, v_max * 20);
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

create or replace function public.validate_promo_code(
  p_code text,
  p_subtotal numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_code     text := upper(btrim(coalesce(p_code, '')));
  v_sub      numeric(10,2) := greatest(round(coalesce(p_subtotal, 0), 2), 0);
  v_promo    public.promo_codes;
  v_discount numeric(10,2);
  v_today    date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.check_rate_limit('promo-global', public.internal_rate_key('promo-ip')) then
    return jsonb_build_object('ok', false, 'error', 'TOO_MANY_ATTEMPTS');
  end if;

  if v_code = '' or v_code !~ '^[A-Z0-9_-]{3,24}$' then
    return jsonb_build_object('ok', false, 'error', 'PROMO_INVALID');
  end if;

  select * into v_promo from public.promo_codes where code = v_code;
  if not found or not v_promo.is_active then
    return jsonb_build_object('ok', false, 'error', 'PROMO_INVALID');
  end if;

  if v_promo.expires_at is not null and v_promo.expires_at < v_today then
    return jsonb_build_object('ok', false, 'error', 'PROMO_EXPIRED');
  end if;

  if v_promo.max_uses is not null and v_promo.used_count >= v_promo.max_uses then
    return jsonb_build_object('ok', false, 'error', 'PROMO_LIMIT_REACHED');
  end if;

  if v_sub < v_promo.min_order_amount then
    return jsonb_build_object(
      'ok', false,
      'error', 'PROMO_MIN_ORDER',
      'minOrderAmount', v_promo.min_order_amount
    );
  end if;

  v_discount := public.compute_promo_discount(v_promo, v_sub);
  if v_discount <= 0 then
    return jsonb_build_object('ok', false, 'error', 'PROMO_MIN_ORDER', 'minOrderAmount', greatest(v_promo.min_order_amount, 2));
  end if;

  return jsonb_build_object(
    'ok', true,
    'code', v_promo.code,
    'description', v_promo.description,
    'discountType', v_promo.discount_type,
    'discountValue', v_promo.discount_value,
    'minOrderAmount', v_promo.min_order_amount,
    'maxDiscountAmount', v_promo.max_discount_amount,
    'discountAmount', v_discount
  );
end $$;

revoke all on function public.validate_promo_code(text, numeric) from public;
grant execute on function public.validate_promo_code(text, numeric) to anon, authenticated;
