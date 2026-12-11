-- 0109: payment / refund / promo hardening (third audit).
--  1. orders.gateway_session_at: stamped when a gateway checkout session opens. expire_unpaid_orders skips an order whose
--     session is under 30 minutes old, so a customer paying at the last minute is not cancelled (stock released) after the money is taken.
--     The column is ignored by orders_touch, like the other gateway columns, so it never renews the unpaid window.
--  2. orders: CHECK refunded_amount <= amount paid (NOT VALID: new and changed rows only, existing rows are not scanned).
--  3. record_order_return: refund share is multiplied before it is divided, exactly like refund_return and src/features/orders/refund.ts.
--  4. compute_promo_discount: a percent cap is a whole rupee (floor), as the rule says; promo_codes.discount_value has at most 2 decimals
--     so the TS and SQL totals cannot differ.

alter table public.orders add column if not exists gateway_session_at timestamptz;

alter table public.orders drop constraint if exists orders_refund_within_paid;
alter table public.orders add constraint orders_refund_within_paid
  check (coalesce(refunded_amount, 0) <= coalesce(payment_amount, total) + 0.005) not valid;

alter table public.promo_codes drop constraint if exists promo_codes_discount_value_2dp;
alter table public.promo_codes add constraint promo_codes_discount_value_2dp
  check (discount_value = round(discount_value, 2)) not valid;

create or replace function public.touch_orders_updated_at()
returns trigger language plpgsql as $$
declare
  v_ignored text[] := array['updated_at', 'customer_name', 'phone', 'address', 'city', 'pincode', 'note',
                            'delivery_updated_at', 'payment_gateway', 'gateway_order_id', 'gateway_session_at'];
begin
  if (to_jsonb(new) - v_ignored) is not distinct from (to_jsonb(old) - v_ignored) then
    new.updated_at = old.updated_at;
  else
    new.updated_at = now();
  end if;
  return new;
end $$;

create or replace function public.record_gateway_session(
  p_code             text,
  p_gateway          text,
  p_gateway_order_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_gw    text := lower(btrim(coalesce(p_gateway, '')));
  v_gid   text := btrim(coalesce(p_gateway_order_id, ''));
begin
  if coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and session_user not in ('postgres', 'supabase_admin') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;

  if v_gw not in ('razorpay', 'cashfree', 'phonepe', 'stripe') then
    raise exception 'GATEWAY_UNAVAILABLE';
  end if;
  if v_gid !~ '^[A-Za-z0-9_.:-]{4,80}$' then
    raise exception 'GATEWAY_UNAVAILABLE';
  end if;

  select * into v_order
  from public.orders
  where order_code = upper(btrim(coalesce(p_code, '')))
  for update;

  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.status = 'cancelled' then raise exception 'ORDER_CANCELLED'; end if;
  if v_order.payment_status in ('paid', 'refunded') then raise exception 'ALREADY_PAID'; end if;

  update public.orders
  set payment_gateway = v_gw,
      gateway_order_id = v_gid,
      gateway_session_at = now()
  where id = v_order.id;

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.record_gateway_session(text, text, text) from public, anon, authenticated;
grant execute on function public.record_gateway_session(text, text, text) to service_role;

create or replace function public.expire_unpaid_orders()
returns int
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_hours            int;
  v_submitted_hours  constant int := 72;
  v_ids              uuid[];
  v_count            int;
begin
  select unpaid_order_expiry_hours into v_hours from public.store_settings limit 1;
  if coalesce(v_hours, 0) <= 0 then return 0; end if;

  select coalesce(array_agg(x.id), '{}') into v_ids from (
    select o.id from public.orders o
    where o.status = 'pending'
      and (
        (o.payment_status in ('pending', 'failed')
          and (o.gateway_session_at is null or o.gateway_session_at < now() - interval '30 minutes')
          and greatest(o.created_at, coalesce(o.updated_at, o.created_at)) < now() - make_interval(hours => v_hours))
        or
        (o.payment_status = 'submitted'
          and coalesce(o.payment_window_started_at, o.payment_submitted_at, o.updated_at, o.created_at) < now() - make_interval(hours => v_submitted_hours))
      )
    order by o.id
    for update skip locked
  ) x;
  if cardinality(v_ids) = 0 then return 0; end if;

  perform p.id from public.products p
  where p.id in (
    select (e ->> 'productId')::uuid from public.orders o, jsonb_array_elements(o.items) e where o.id = any (v_ids)
  )
  order by p.id for update;

  update public.orders
  set status = 'cancelled',
      cancel_reason = case when payment_status = 'submitted'
                           then 'Payment could not be verified in time'
                           else 'Payment not received in time' end,
      cancelled_by = 'system',
      cancelled_at = now()
  where id = any (v_ids)
    and status = 'pending' and payment_status in ('pending', 'failed', 'submitted');
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke all on function public.expire_unpaid_orders() from public, anon, authenticated;

create or replace function public.record_order_return(
  p_order_id uuid, p_items jsonb, p_reason text, p_refund boolean, p_request_id uuid default null
)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_order         public.orders;
  v_item          jsonb;
  v_pid           uuid;
  v_vid           text;
  v_has_var       boolean;
  v_qty           int;
  v_ordered       int;
  v_returned      int;
  v_inflight      int;
  v_restocked     int := 0;
  v_rows          int;
  v_clean         jsonb := '[]'::jsonb;
  v_price         numeric;
  v_value         numeric := 0;
  v_items_all     numeric;
  v_items_net     numeric;
  v_raw_prev      numeric;
  v_this_refund   numeric := 0;
  v_paid          numeric;
  v_new_ref       numeric;
  v_full          boolean := false;
  v_refunded      numeric := 0;
  v_ret_id        uuid;
  v_res_type      text := 'refund';
  v_exchange_mode text := 'standard';
  v_do_refund     boolean := false;
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.status <> 'delivered' then raise exception 'NOT_DELIVERED'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'NO_ITEMS'; end if;

  if p_request_id is null then raise exception 'REQUEST_REQUIRED'; end if;

  select coalesce(r.resolution_type, 'refund'), coalesce(r.exchange_mode, 'standard')
    into v_res_type, v_exchange_mode
  from public.return_requests r
  where r.id = p_request_id and r.order_id = p_order_id and r.status = 'approved'
  for update;
  if not found then raise exception 'REQUEST_NOT_OPEN'; end if;

  v_do_refund := coalesce(p_refund, false) and v_res_type <> 'exchange' and v_order.payment_status = 'paid';

  if exists (
    select 1 from (
      select e ->> 'productId' as pid,
             coalesce(nullif(btrim(coalesce(e ->> 'variantId', '')), ''), '') as vid,
             sum(case when coalesce((e ->> 'quantity')::int, 0) >= 1 then (e ->> 'quantity')::int else 0 end) as q
      from jsonb_array_elements(p_items) e
      group by 1, 2
    ) a
    where a.q > coalesce((
      select sum((x ->> 'quantity')::int)
      from public.return_requests r, jsonb_array_elements(r.items) x
      where r.id = p_request_id
        and x ->> 'productId' = a.pid
        and (
          coalesce(nullif(btrim(coalesce(x ->> 'variantId', '')), ''), '') = a.vid
          or coalesce(nullif(btrim(coalesce(x ->> 'variantId', '')), ''), '') = ''
        )
    ), 0)
  ) or exists (
    select 1 from (
      select e ->> 'productId' as pid,
             sum(case when coalesce((e ->> 'quantity')::int, 0) >= 1 then (e ->> 'quantity')::int else 0 end) as q
      from jsonb_array_elements(p_items) e
      group by 1
    ) p_tot
    where p_tot.q > coalesce((
      select sum((x ->> 'quantity')::int)
      from public.return_requests r, jsonb_array_elements(r.items) x
      where r.id = p_request_id
        and x ->> 'productId' = p_tot.pid
    ), 0)
  ) then
    raise exception 'NOT_IN_REQUEST';
  end if;

  perform p.id from public.products p
  where p.id in (
    select (e ->> 'productId')::uuid from jsonb_array_elements(p_items) e
    where e ->> 'productId' is not null
  )
  order by p.id for update;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid := (v_item ->> 'productId')::uuid;
    v_vid := nullif(btrim(coalesce(v_item ->> 'variantId', '')), '');
    v_qty := (v_item ->> 'quantity')::int;
    if v_qty is null or v_qty < 1 then continue; end if;

    select exists (
      select 1 from jsonb_array_elements(v_order.items) e
      where (e ->> 'productId')::uuid = v_pid
        and nullif(btrim(coalesce(e ->> 'variantId', '')), '') is not null
    ) into v_has_var;

    if v_has_var and v_vid is null then
      raise exception 'ITEM_NOT_IN_ORDER';
    end if;

    select coalesce(sum((e ->> 'quantity')::int), 0), coalesce(max((e ->> 'price')::numeric), 0)
      into v_ordered, v_price
    from jsonb_array_elements(v_order.items) e
    where (e ->> 'productId')::uuid = v_pid
      and coalesce(nullif(btrim(coalesce(e ->> 'variantId', '')), ''), '') = coalesce(v_vid, '');
    if v_ordered = 0 then raise exception 'ITEM_NOT_IN_ORDER'; end if;

    select coalesce(sum((r ->> 'quantity')::int), 0) into v_returned
    from public.order_returns o, jsonb_array_elements(o.items) r
    where o.order_id = p_order_id
      and coalesce(o.resolution_type, 'refund') <> 'exchange'
      and (r ->> 'productId')::uuid = v_pid
      and coalesce(nullif(btrim(coalesce(r ->> 'variantId', '')), ''), '') = coalesce(v_vid, '');

    select coalesce(sum((c ->> 'quantity')::int), 0) into v_inflight
    from jsonb_array_elements(v_clean) c
    where (c ->> 'productId')::uuid = v_pid
      and coalesce(nullif(btrim(coalesce(c ->> 'variantId', '')), ''), '') = coalesce(v_vid, '');

    if v_returned + v_inflight + v_qty > v_ordered then raise exception 'TOO_MANY_RETURNED'; end if;

    if coalesce((v_item ->> 'restock')::boolean, false) then
      if v_vid is not null then
        update public.products p
        set variants = (
          select coalesce(jsonb_agg(
            case
              when (v ->> 'id') = v_vid
                then jsonb_set(v, '{stock}', to_jsonb(least(100000, coalesce((v ->> 'stock')::int, 0) + v_qty)))
              else v
            end
          ), '[]'::jsonb)
          from jsonb_array_elements(p.variants) v
        ),
        restocked_at = case
          when exists (
            select 1 from jsonb_array_elements(p.variants) v
            where (v ->> 'id') = v_vid and coalesce((v ->> 'stock')::int, 0) = 0
          ) and v_qty > 0 then now()
          else p.restocked_at
        end
        where p.id = v_pid
          and jsonb_typeof(p.variants) = 'array'
          and jsonb_array_length(p.variants) > 0;
      end if;

      update public.products
         set stock = least(100000, stock + v_qty),
             restocked_at = case when stock = 0 and v_qty > 0 then now() else restocked_at end
       where id = v_pid;
      get diagnostics v_rows = row_count;
      if v_rows > 0 then v_restocked := v_restocked + v_qty; end if;
    end if;

    if v_res_type = 'exchange' then
      if v_vid is not null then
        update public.products p
        set variants = (
          select coalesce(jsonb_agg(
            case
              when (v ->> 'id') = v_vid
                then jsonb_set(v, '{stock}', to_jsonb(greatest(0, coalesce((v ->> 'stock')::int, 0) - v_qty)))
              else v
            end
          ), '[]'::jsonb)
          from jsonb_array_elements(p.variants) v
        )
        where p.id = v_pid
          and jsonb_typeof(p.variants) = 'array'
          and jsonb_array_length(p.variants) > 0;
      end if;

      update public.products set stock = greatest(0, stock - v_qty) where id = v_pid;
    end if;

    v_value := v_value + v_price * v_qty;
    v_clean := v_clean || jsonb_strip_nulls(jsonb_build_object(
      'productId', v_pid,
      'variantId', v_vid,
      'name', left(coalesce(v_item ->> 'name', ''), 120),
      'quantity', v_qty,
      'restock', coalesce((v_item ->> 'restock')::boolean, false)
    ));
  end loop;

  if jsonb_array_length(v_clean) = 0 then raise exception 'NO_ITEMS'; end if;

  insert into public.order_returns (order_id, items, reason, refunded, refund_amount, resolution_type)
  values (
    p_order_id,
    v_clean,
    nullif(left(btrim(coalesce(p_reason, '')), 300), ''),
    v_do_refund,
    null,
    v_res_type
  )
  returning id into v_ret_id;

  if v_res_type = 'exchange' and v_exchange_mode = 'doorstep' then
    update public.return_requests
    set status = 'received',
        received_at = now(),
        picked_up_at = coalesce(picked_up_at, now()),
        exchange_status = 'delivered',
        exchange_shipped_at = now(),
        exchange_delivered_at = now(),
        exchange_tracking = coalesce(exchange_tracking, 'Doorstep exchange')
    where id = p_request_id and status = 'approved';
  else
    update public.return_requests
    set status = 'received', received_at = now(), picked_up_at = coalesce(picked_up_at, now())
    where id = p_request_id and status = 'approved';
  end if;
  if not found then raise exception 'REQUEST_NOT_OPEN'; end if;

  if v_do_refund then
    select coalesce(sum((e ->> 'price')::numeric * (e ->> 'quantity')::int), 0) into v_items_all
    from jsonb_array_elements(v_order.items) e;
    v_paid := coalesce(v_order.payment_amount, v_order.total);
    v_items_net := least(greatest(v_items_all - coalesce(v_order.discount_amount, 0), 0), v_paid);

    select coalesce(sum(public.return_items_value(v_order.items, r.items)), 0)
      into v_raw_prev
    from public.order_returns r
    where r.order_id = p_order_id and r.refunded and r.id <> v_ret_id;

    if v_raw_prev + v_value >= v_items_all - 0.005 then
      v_full := true;
      v_this_refund := greatest(round(v_items_net - coalesce(v_order.refunded_amount, 0), 2), 0);
      v_new_ref := round(coalesce(v_order.refunded_amount, 0) + v_this_refund, 2);
      update public.orders set payment_status = 'refunded', refunded_at = now(), refunded_amount = v_new_ref
      where id = p_order_id;
    else
      v_this_refund := least(
        round(case when v_items_all > 0 then v_value * v_items_net / v_items_all else 0 end, 2),
        greatest(round(v_items_net - coalesce(v_order.refunded_amount, 0), 2), 0)
      );
      v_new_ref := round(coalesce(v_order.refunded_amount, 0) + v_this_refund, 2);
      update public.orders set refunded_amount = v_new_ref where id = p_order_id;
    end if;

    update public.order_returns set refund_amount = v_this_refund where id = v_ret_id;
    v_refunded := v_new_ref;
  end if;

  return jsonb_build_object(
    'ok', true,
    'restocked', v_restocked,
    'refundedAmount', v_refunded,
    'fullyRefunded', v_full
  );
end $$;

revoke all on function public.record_order_return(uuid, jsonb, text, boolean, uuid) from public, anon;
grant execute on function public.record_order_return(uuid, jsonb, text, boolean, uuid) to authenticated;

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
      v_raw := floor(p_promo.max_discount_amount);
    end if;
  else
    v_raw := ceil(round(p_promo.discount_value, 2));
  end if;

  -- Never allow discount to reduce items subtotal below ₹1 so UPI payment always has a positive payable amount
  -- (floor keeps the cap a whole rupee too).
  return greatest(least(v_raw, floor(round(v_sub - 1, 2))), 0);
end $$;

revoke all on function public.compute_promo_discount(public.promo_codes, numeric) from public, anon, authenticated;
