-- My orders search also matches the order total (4543) and the India-time order date (28 nov 2026). Replaces the body from 0102.
create or replace function public.order_search_text(o public.orders)
returns text
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select lower(concat_ws(' ',
    o.order_code, o.customer_name, o.phone, o.address, o.city, o.pincode, o.note,
    o.payment_reference, o.shipping_carrier, o.tracking_number,
    o.total::text,
    to_char(o.created_at at time zone 'Asia/Kolkata', 'DD Mon YYYY'),
    case when jsonb_typeof(o.items) = 'array'
      then (select string_agg(concat_ws(' ', i->>'name', i->>'slug'), ' ') from jsonb_array_elements(o.items) i)
    end))
$$;

revoke all on function public.order_search_text(public.orders) from public, anon;
grant execute on function public.order_search_text(public.orders) to authenticated;
