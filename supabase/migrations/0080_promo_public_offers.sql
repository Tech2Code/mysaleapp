-- Promo offers customers can browse at checkout.
--  1. promo_codes.is_public: the admin chooses which codes are listed ("Show to customers"). Default off, so every existing code stays private.
--  2. list_public_promo_codes(): the ONLY way anon/authenticated read promo codes (the table itself stays admin-only through RLS).
--     It returns public codes that are active, not expired (India date, same rule as validate_promo_code) and not used up,
--     and never exposes used_count / max_uses.

alter table public.promo_codes
  add column if not exists is_public boolean not null default false;

create or replace function public.list_public_promo_codes()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'code', p.code,
        'description', p.description,
        'discountType', p.discount_type,
        'discountValue', p.discount_value,
        'minOrderAmount', p.min_order_amount,
        'maxDiscountAmount', p.max_discount_amount,
        'expiresAt', p.expires_at
      )
      order by p.created_at desc
    )
    from public.promo_codes p
    where p.is_public
      and p.is_active
      and (p.expires_at is null or p.expires_at >= v_today)
      and (p.max_uses is null or p.used_count < p.max_uses)
  ), '[]'::jsonb);
end $$;

revoke all on function public.list_public_promo_codes() from public;
grant execute on function public.list_public_promo_codes() to anon, authenticated;
