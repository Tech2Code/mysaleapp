-- =====================================================================
-- 0084: Address change REQUESTS (hybrid edit rule)
--   pending   -> the customer edits the address directly (update_order_delivery, as before 0083)
--   confirmed -> the customer sends a request, the admin approves or rejects it
--   packed+   -> locked
-- Fixes forward 0083 (which opened direct edits for confirmed orders): update_order_delivery is pending-only again.
--  * address_change_requests : one row per request; at most ONE open ("requested") request per order
--  * request_address_change / withdraw_address_change : signed-in owner only (guests use WhatsApp)
--  * decide_address_change   : admin approves (applies the address) or rejects (reason required)
--  * trigger                 : an order can't be marked packed while a request is open; cancelling closes it
--  * check_rate_limit        : new 'address-change' scope
-- =====================================================================

-- 1. update_order_delivery: pending only again (body identical to 0059/0083 apart from the status check)
create or replace function public.update_order_delivery(
  p_code text, p_phone_last4 text, p_customer jsonb, p_phone text default null
)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_order   public.orders;
  v_id      uuid;
  v_state   text;
  v_name    text := btrim(p_customer ->> 'name');
  v_phone   text := regexp_replace(coalesce(p_customer ->> 'phone', ''), '\D', '', 'g');
  v_address text := btrim(p_customer ->> 'address');
  v_city    text := btrim(p_customer ->> 'city');
  v_pincode text := btrim(p_customer ->> 'pincode');
  v_note    text := nullif(btrim(coalesce(p_customer ->> 'note', '')), '');
begin
  if length(v_phone) = 12 and left(v_phone, 2) = '91' then v_phone := right(v_phone, 10); end if;
  if length(v_phone) = 11 and left(v_phone, 1) = '0'  then v_phone := right(v_phone, 10); end if;

  if v_name is null or char_length(v_name) not between 2 and 80 then raise exception 'INVALID_NAME'; end if;
  if v_phone !~ '^[6-9][0-9]{9}$' then raise exception 'INVALID_PHONE'; end if;
  if v_address is null or char_length(v_address) not between 5 and 300 then raise exception 'INVALID_ADDRESS'; end if;
  if v_city is null or char_length(v_city) not between 2 and 60 then raise exception 'INVALID_CITY'; end if;
  if v_pincode !~ '^[1-9][0-9]{5}$' then raise exception 'INVALID_PINCODE'; end if;
  if v_note is not null and char_length(v_note) > 500 then raise exception 'INVALID_NOTE'; end if;

  select g.res_id, g.res_state into v_id, v_state
  from public.find_order_for_guest(p_code, p_phone_last4, p_phone, true) g;
  if v_state = 'locked' then return jsonb_build_object('ok', false, 'error', 'TOO_MANY_ATTEMPTS'); end if;
  if v_state <> 'ok' then return jsonb_build_object('ok', false, 'error', 'ORDER_NOT_FOUND'); end if;

  select * into v_order from public.orders where id = v_id for update;
  if v_order.user_id is not null and auth.uid() is distinct from v_order.user_id then
    return jsonb_build_object('ok', false, 'error', 'ORDER_NOT_FOUND');
  end if;
  if v_order.status::text <> 'pending' then raise exception 'NOT_EDITABLE'; end if;

  update public.orders
  set customer_name = v_name, phone = v_phone, address = v_address,
      city = v_city, pincode = v_pincode, note = v_note, delivery_updated_at = now()
  where id = v_order.id;

  return jsonb_build_object('phoneLast4', right(v_phone, 4));
end $$;

revoke all on function public.update_order_delivery(text, text, jsonb, text) from public;
grant execute on function public.update_order_delivery(text, text, jsonb, text) to anon, authenticated;

-- 2. Requests table
create table if not exists public.address_change_requests (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders(id) on delete cascade,
  -- the address the customer wants (same shape and limits as orders)
  customer_name text not null check (char_length(customer_name) between 2 and 80),
  phone         text not null check (phone ~ '^[6-9][0-9]{9}$'),
  address       text not null check (char_length(address) between 5 and 300),
  city          text not null check (char_length(city) between 2 and 60),
  pincode       text not null check (pincode ~ '^[1-9][0-9]{5}$'),
  note          text check (note is null or char_length(note) <= 500),
  reason        text check (reason is null or char_length(reason) <= 200),
  status        text not null default 'requested'
                check (status in ('requested', 'approved', 'rejected', 'withdrawn')),
  -- shown to the customer: why it was rejected
  admin_note    text check (admin_note is null or char_length(admin_note) <= 300),
  created_at    timestamptz not null default now(),
  decided_at    timestamptz
);
create index if not exists address_change_requests_order_idx on public.address_change_requests (order_id, created_at desc);
create index if not exists address_change_requests_open_idx on public.address_change_requests (status) where status = 'requested';
create unique index if not exists address_change_requests_one_open_uniq
  on public.address_change_requests (order_id) where status = 'requested';

alter table public.address_change_requests enable row level security;
drop policy if exists "address requests read own or admin" on public.address_change_requests;
create policy "address requests read own or admin" on public.address_change_requests for select
  using (
    public.is_admin()
    or exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid())
  );
-- no insert/update/delete policies: rows are only written by the functions below
revoke all on public.address_change_requests from anon;
revoke insert, update, delete, truncate on public.address_change_requests from authenticated;

-- 3. Customer: request a change (signed-in owner of a CONFIRMED order)
create or replace function public.request_address_change(p_code text, p_customer jsonb, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_order   public.orders;
  v_name    text := btrim(p_customer ->> 'name');
  v_phone   text := regexp_replace(coalesce(p_customer ->> 'phone', ''), '\D', '', 'g');
  v_address text := btrim(p_customer ->> 'address');
  v_city    text := btrim(p_customer ->> 'city');
  v_pincode text := btrim(p_customer ->> 'pincode');
  v_note    text := nullif(btrim(coalesce(p_customer ->> 'note', '')), '');
  v_reason  text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
  v_id      uuid;
begin
  if auth.uid() is null then raise exception 'ORDER_NOT_FOUND'; end if;
  if length(v_phone) = 12 and left(v_phone, 2) = '91' then v_phone := right(v_phone, 10); end if;
  if length(v_phone) = 11 and left(v_phone, 1) = '0'  then v_phone := right(v_phone, 10); end if;

  if v_name is null or char_length(v_name) not between 2 and 80 then raise exception 'INVALID_NAME'; end if;
  if v_phone !~ '^[6-9][0-9]{9}$' then raise exception 'INVALID_PHONE'; end if;
  if v_address is null or char_length(v_address) not between 5 and 300 then raise exception 'INVALID_ADDRESS'; end if;
  if v_city is null or char_length(v_city) not between 2 and 60 then raise exception 'INVALID_CITY'; end if;
  if v_pincode !~ '^[1-9][0-9]{5}$' then raise exception 'INVALID_PINCODE'; end if;
  if v_note is not null and char_length(v_note) > 500 then raise exception 'INVALID_NOTE'; end if;

  select * into v_order from public.orders
  where order_code = upper(btrim(coalesce(p_code, ''))) and user_id = auth.uid()
  for update;
  if not found then raise exception 'ORDER_NOT_FOUND'; end if;
  if v_order.status::text <> 'confirmed' then raise exception 'NOT_REQUESTABLE'; end if;

  if v_order.customer_name = v_name and v_order.phone = v_phone and v_order.address = v_address
     and v_order.city = v_city and v_order.pincode = v_pincode
     and coalesce(v_order.note, '') = coalesce(v_note, '') then
    raise exception 'NO_CHANGE';
  end if;

  if exists (select 1 from public.address_change_requests r where r.order_id = v_order.id and r.status = 'requested') then
    raise exception 'REQUEST_ALREADY_OPEN';
  end if;

  insert into public.address_change_requests (order_id, customer_name, phone, address, city, pincode, note, reason)
  values (v_order.id, v_name, v_phone, v_address, v_city, v_pincode, v_note, v_reason)
  returning id into v_id;

  return jsonb_build_object('id', v_id);
end $$;

revoke all on function public.request_address_change(text, jsonb, text) from public, anon;
grant execute on function public.request_address_change(text, jsonb, text) to authenticated;

-- 4. Customer: withdraw an open request
create or replace function public.withdraw_address_change(p_request_id uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_order_id uuid;
begin
  select r.order_id into v_order_id
  from public.address_change_requests r
  join public.orders o on o.id = r.order_id
  where r.id = p_request_id and o.user_id = auth.uid();
  if not found then raise exception 'REQUEST_NOT_OPEN'; end if;

  -- lock order: order row first
  perform 1 from public.orders where id = v_order_id for update;

  update public.address_change_requests
  set status = 'withdrawn', decided_at = now()
  where id = p_request_id and status = 'requested';
  if not found then raise exception 'REQUEST_NOT_OPEN'; end if;

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.withdraw_address_change(uuid) from public, anon;
grant execute on function public.withdraw_address_change(uuid) to authenticated;

-- 5. Admin: approve (applies the address) or reject (reason required)
create or replace function public.decide_address_change(p_request_id uuid, p_approve boolean, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_order_id uuid;
  v_order    public.orders;
  v_req      public.address_change_requests;
  v_note     text := nullif(left(btrim(coalesce(p_note, '')), 300), '');
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;

  select r.order_id into v_order_id from public.address_change_requests r where r.id = p_request_id;
  if not found then raise exception 'REQUEST_NOT_OPEN'; end if;

  -- lock order: order row first, then the request
  select * into v_order from public.orders where id = v_order_id for update;
  select * into v_req from public.address_change_requests where id = p_request_id for update;
  if v_req.status <> 'requested' then raise exception 'REQUEST_NOT_OPEN'; end if;

  if p_approve then
    if v_order.status::text <> 'confirmed' then raise exception 'NOT_EDITABLE'; end if;
    update public.orders
    set customer_name = v_req.customer_name, phone = v_req.phone, address = v_req.address,
        city = v_req.city, pincode = v_req.pincode, note = v_req.note, delivery_updated_at = now()
    where id = v_order.id;
  elsif v_note is null then
    raise exception 'NOTE_REQUIRED';
  end if;

  update public.address_change_requests
  set status = case when p_approve then 'approved' else 'rejected' end,
      admin_note = v_note,
      decided_at = now()
  where id = p_request_id;

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.decide_address_change(uuid, boolean, text) from public, anon;
grant execute on function public.decide_address_change(uuid, boolean, text) to authenticated;

-- 6. An order can't be packed while a request waits for a decision; cancelling closes the request
create or replace function public.guard_address_requests()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.status::text = old.status::text then return new; end if;

  if new.status::text = 'cancelled' then
    update public.address_change_requests
    set status = 'rejected', admin_note = 'The order was cancelled.', decided_at = now()
    where order_id = new.id and status = 'requested';
  elsif old.status::text = 'confirmed' and new.status::text in ('packed', 'shipped', 'delivered')
        and exists (select 1 from public.address_change_requests r where r.order_id = new.id and r.status = 'requested') then
    raise exception 'ADDRESS_REQUEST_OPEN' using errcode = 'P0001';
  end if;
  return new;
end $$;

revoke all on function public.guard_address_requests() from public, anon, authenticated;

drop trigger if exists orders_guard_address_requests on public.orders;
create trigger orders_guard_address_requests
  before update of status on public.orders
  for each row execute function public.guard_address_requests();

-- 7. Rate limit: add the 'address-change' scope (all other scopes unchanged from 0062)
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
    where ctid in (select ctid from public.rate_limits where window_start < now() - interval '1 hour' limit 1000);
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
