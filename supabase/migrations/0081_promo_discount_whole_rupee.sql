-- Promo discounts are a whole number of rupees, rounded UP, so checkout never shows paise in "You save".
-- Mirrors src/features/orders/pricing.ts `computePromoDiscount` (keep both in sync).
-- create_order / validate_promo_code already call this function, so replacing the body is enough.
create or replace function public.compute_promo_discount(
  p_promo public.promo_codes,
  p_subtotal numeric
)
returns numeric
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_sub numeric(10,2) := greatest(round(coalesce(p_subtotal, 0), 2), 0);
  v_raw numeric(10,2) := 0;
begin
  if v_sub <= 1 then
    return 0;
  end if;

  if p_promo.discount_type = 'percent' then
    v_raw := ceil((v_sub * p_promo.discount_value) / 100.0);
    if p_promo.max_discount_amount is not null and v_raw > p_promo.max_discount_amount then
      v_raw := round(p_promo.max_discount_amount, 2);
    end if;
  else
    v_raw := ceil(round(p_promo.discount_value, 2));
  end if;

  -- Never allow discount to reduce items subtotal below ₹1 so UPI payment always has a positive payable amount
  -- (floor keeps the cap a whole rupee too).
  return greatest(least(v_raw, floor(round(v_sub - 1, 2))), 0);
end $$;

revoke all on function public.compute_promo_discount(public.promo_codes, numeric) from public, anon, authenticated;
