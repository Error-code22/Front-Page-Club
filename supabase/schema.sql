-- =====================================================================
-- CLUB POS — Supabase schema (Postgres)
-- Paste the WHOLE file into Supabase > SQL Editor > New query > Run.
-- Run it ONCE on a fresh project. Then (optional, dev only) run seed_demo.sql.
--
-- Design rules baked in here:
--   * Stock is a LEDGER (stock_movements). Current stock = sum of movements.
--   * Sales / sale items / stock movements / audit log are APPEND-ONLY.
--   * Sales are created through create_sale() (idempotent, safe to retry offline).
--   * Sales are cancelled through void_sale() (manager/owner only, needs a reason).
--   * Roles: owner > manager > cashier. Enforced by Row Level Security.
--   * Low-stock alerts are created by a trigger when stock CROSSES the threshold.
-- =====================================================================

-- ---------- ENUMS ----------------------------------------------------
create type public.user_role      as enum ('owner', 'manager', 'cashier');
create type public.movement_type  as enum ('opening', 'restock', 'sale', 'sale_void', 'spoilage', 'adjustment');
create type public.sale_status    as enum ('completed', 'voided');
create type public.payment_method as enum ('cash', 'mpesa', 'card', 'tab');
create type public.payment_status as enum ('pending', 'confirmed', 'failed', 'refunded');
create type public.payment_kind   as enum ('sale', 'tab_settlement');
create type public.alert_type     as enum ('low_stock', 'out_of_stock');

-- ---------- PROFILES (one per auth user) -----------------------------
create table public.profiles (
  id               uuid primary key references auth.users(id) on delete cascade,
  full_name        text not null default '',
  email            text,
  phone            text,
  role             public.user_role not null default 'cashier',
  is_active        boolean not null default true,
  notify_low_stock boolean not null default true,
  created_at       timestamptz not null default now()
);

-- ---------- ROLE HELPERS (used by RLS + functions) -------------------
create or replace function public.app_role()
returns public.user_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select public.app_role() is not null
$$;

create or replace function public.is_manager()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.app_role() in ('owner', 'manager'), false)
$$;

create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.app_role() = 'owner', false)
$$;

-- ---------- GENERIC TRIGGER HELPERS ----------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create or replace function public.block_modification()
returns trigger language plpgsql as $$
begin
  raise exception '% on % is not allowed (this table is append-only)', tg_op, tg_table_name;
end $$;

-- ---------- AUDIT LOG (append-only) ----------------------------------
create table public.audit_log (
  id         bigint generated always as identity primary key,
  actor_id   uuid default auth.uid(),
  action     text not null,
  entity     text not null,
  entity_id  text,
  details    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_created_idx on public.audit_log (created_at desc);
create trigger audit_log_immutable before update or delete on public.audit_log
  for each row execute function public.block_modification();

create or replace function public.write_audit(p_action text, p_entity text, p_entity_id text, p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (actor_id, action, entity, entity_id, details)
  values (auth.uid(), p_action, p_entity, p_entity_id, coalesce(p_details, '{}'::jsonb));
end $$;

-- ---------- PROFILE TRIGGERS -----------------------------------------
-- First person to ever sign up becomes the OWNER. Everyone after is a cashier
-- until an owner promotes them. (Turn OFF public sign-ups in Supabase Auth settings
-- once the owner account exists; staff are created by the create-staff Edge Function.)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_role public.user_role;
begin
  if not exists (select 1 from public.profiles) then
    v_role := 'owner';
  else
    v_role := 'cashier';
  end if;
  insert into public.profiles (id, full_name, email, role)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''), new.email, v_role);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Only an owner may change role / active flag / email. Never lose the last owner.
create or replace function public.protect_profile_columns()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and public.app_role() is distinct from 'owner' then
    if new.role is distinct from old.role
       or new.is_active is distinct from old.is_active
       or new.email is distinct from old.email
       or new.id is distinct from old.id then
      raise exception 'only an owner can change role, active status or email';
    end if;
  end if;
  if old.role = 'owner' and (new.role <> 'owner' or not new.is_active) then
    if not exists (select 1 from public.profiles where role = 'owner' and is_active and id <> old.id) then
      raise exception 'cannot demote or deactivate the last active owner';
    end if;
  end if;
  return new;
end $$;

create trigger profiles_protect before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- ---------- SETTINGS -------------------------------------------------
create table public.settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
create trigger settings_touch before update on public.settings
  for each row execute function public.touch_updated_at();

insert into public.settings (key, value) values
  ('club_name',                   '"My Club"'),
  ('currency',                    '"KES"'),
  ('timezone',                    '"Africa/Nairobi"'),
  ('receipt_footer',              '"Thank you, come again!"'),
  ('default_low_stock_threshold', '5');

-- ---------- CATALOGUE ------------------------------------------------
create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.products (
  id                  uuid primary key default gen_random_uuid(),
  category_id         uuid references public.categories(id) on delete set null,
  name                text not null check (length(trim(name)) > 0),
  sku                 text unique,
  barcode             text unique,
  unit                text not null default 'piece',
  price               numeric(12,2) not null check (price >= 0),
  track_stock         boolean not null default true,
  low_stock_threshold integer not null default 5 check (low_stock_threshold >= 0),
  is_active           boolean not null default true,   -- soft delete: never DELETE products
  image_url           text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index products_category_idx on public.products (category_id);
create index products_name_idx     on public.products (lower(name));
create index products_updated_idx  on public.products (updated_at);
create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();

-- Cost price lives in its own table so cashiers can never read it.
create table public.product_costs (
  product_id uuid primary key references public.products(id) on delete cascade,
  cost_price numeric(12,2) not null default 0 check (cost_price >= 0),
  updated_at timestamptz not null default now()
);
create trigger product_costs_touch before update on public.product_costs
  for each row execute function public.touch_updated_at();

-- Audit price / active changes (catches "quietly changed the price" fraud)
create or replace function public.audit_product_changes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.price is distinct from old.price
     or new.is_active is distinct from old.is_active
     or new.name is distinct from old.name then
    insert into public.audit_log (actor_id, action, entity, entity_id, details)
    values (auth.uid(), 'product_updated', 'product', new.id::text,
            jsonb_build_object('old_price', old.price, 'new_price', new.price,
                               'old_active', old.is_active, 'new_active', new.is_active,
                               'old_name', old.name, 'new_name', new.name));
  end if;
  return new;
end $$;
create trigger products_audit after update on public.products
  for each row execute function public.audit_product_changes();

-- Price history: lets an OFFLINE sale be priced at the price that was in force when it
-- really happened (so a price change never makes a queued sale fail to sync).
create table public.product_price_history (
  id             uuid primary key default gen_random_uuid(),
  product_id     uuid not null references public.products(id) on delete cascade,
  price          numeric(12,2) not null,
  effective_from timestamptz not null default now()
);
create index price_history_lookup_idx on public.product_price_history (product_id, effective_from desc);

create or replace function public.record_price_history()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.price is distinct from old.price then
    insert into public.product_price_history (product_id, price) values (new.id, new.price);
  end if;
  return new;
end $$;
create trigger products_price_history after insert or update on public.products
  for each row execute function public.record_price_history();

-- Price in force at a given moment (falls back to the current price).
-- Lookups are clamped to 3 days back so nobody can back-date a sale to get an old price.
create or replace function public.price_at(p_product_id uuid, p_at timestamptz)
returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select h.price from public.product_price_history h
      where h.product_id = p_product_id
        and h.effective_from <= greatest(p_at, now() - interval '3 days')
      order by h.effective_from desc limit 1),
    (select price from public.products where id = p_product_id)
  )
$$;

-- ---------- STOCK ----------------------------------------------------
-- Cached current quantity per product (kept in sync by trigger from the ledger).
create table public.stock_levels (
  product_id uuid primary key references public.products(id) on delete cascade,
  quantity   integer not null default 0,
  updated_at timestamptz not null default now()
);
create index stock_levels_updated_idx on public.stock_levels (updated_at);

create or replace function public.create_stock_level_row()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.stock_levels (product_id, quantity) values (new.id, 0)
  on conflict (product_id) do nothing;
  return new;
end $$;
create trigger products_create_stock_level after insert on public.products
  for each row execute function public.create_stock_level_row();

create table public.stock_movements (
  id            uuid primary key default gen_random_uuid(),
  product_id    uuid not null references public.products(id),
  movement_type public.movement_type not null,
  quantity      integer not null check (quantity <> 0),     -- signed: + in, - out
  reason        text,
  sale_id       uuid,                                       -- FK added below
  created_by    uuid default auth.uid() references public.profiles(id),
  created_at    timestamptz not null default now(),
  constraint movement_sign_chk check (
       (movement_type in ('opening', 'restock', 'sale_void') and quantity > 0)
    or (movement_type in ('sale', 'spoilage') and quantity < 0)
    or  movement_type = 'adjustment'
  )
);
create index stock_movements_product_idx on public.stock_movements (product_id, created_at desc);
create index stock_movements_sale_idx    on public.stock_movements (sale_id);
create trigger stock_movements_immutable before update or delete on public.stock_movements
  for each row execute function public.block_modification();

-- ---------- ALERTS ---------------------------------------------------
create table public.alerts (
  id                uuid primary key default gen_random_uuid(),
  alert_type        public.alert_type not null,
  product_id        uuid not null references public.products(id),
  quantity_at_time  integer not null,
  threshold_at_time integer not null,
  created_at        timestamptz not null default now(),
  processed_at      timestamptz,        -- set by the notify-owners Edge Function
  acknowledged_by   uuid references public.profiles(id),
  acknowledged_at   timestamptz
);
create index alerts_created_idx on public.alerts (created_at desc);

-- Keep stock_levels in sync and raise an alert ONLY when stock crosses the line
-- (so owners get one message per event, not one per sale).
create or replace function public.apply_stock_movement()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_new integer;
  v_old integer;
  v_threshold integer;
  v_track boolean;
begin
  insert into public.stock_levels (product_id, quantity)
  values (new.product_id, new.quantity)
  on conflict (product_id)
  do update set quantity = public.stock_levels.quantity + excluded.quantity, updated_at = now()
  returning quantity into v_new;

  v_old := v_new - new.quantity;

  select low_stock_threshold, track_stock into v_threshold, v_track
  from public.products where id = new.product_id;

  if v_track then
    if v_new <= 0 and v_old > 0 then
      insert into public.alerts (alert_type, product_id, quantity_at_time, threshold_at_time)
      values ('out_of_stock', new.product_id, v_new, v_threshold);
    elsif v_new <= v_threshold and v_old > v_threshold then
      insert into public.alerts (alert_type, product_id, quantity_at_time, threshold_at_time)
      values ('low_stock', new.product_id, v_new, v_threshold);
    end if;
  end if;
  return new;
end $$;
create trigger stock_movements_apply after insert on public.stock_movements
  for each row execute function public.apply_stock_movement();

-- Safety net: rebuild the cache from the ledger if it ever looks wrong.
create or replace function public.recalculate_stock_levels()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_owner() then
    raise exception 'only an owner can recalculate stock';
  end if;
  insert into public.stock_levels (product_id, quantity)
  select p.id, coalesce(sum(m.quantity), 0)
  from public.products p
  left join public.stock_movements m on m.product_id = p.id
  group by p.id
  on conflict (product_id) do update set quantity = excluded.quantity, updated_at = now();
end $$;

-- ---------- CUSTOMERS, SHIFTS ----------------------------------------
create table public.customers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) > 0),
  phone      text,
  notes      text,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.shifts (
  id            uuid primary key default gen_random_uuid(),   -- may be client-generated
  opened_by     uuid not null default auth.uid() references public.profiles(id),
  opened_at     timestamptz not null default now(),
  opening_float numeric(12,2) not null default 0 check (opening_float >= 0),
  closed_at     timestamptz,
  closed_by     uuid references public.profiles(id),
  expected_cash numeric(12,2),
  counted_cash  numeric(12,2),
  variance      numeric(12,2),
  notes         text
);
create unique index one_open_shift_per_user on public.shifts (opened_by) where closed_at is null;

-- ---------- SALES ----------------------------------------------------
create table public.sales (
  id          uuid primary key,                                -- generated by the CLIENT (idempotency key)
  receipt_no  bigint generated always as identity unique,
  device_id   text,
  local_ref   text,                                            -- e.g. "TAB1-000123" shown on offline receipts
  shift_id    uuid references public.shifts(id),
  cashier_id  uuid not null references public.profiles(id),
  customer_id uuid references public.customers(id),
  status      public.sale_status not null default 'completed',
  subtotal    numeric(12,2) not null check (subtotal >= 0),
  discount    numeric(12,2) not null default 0 check (discount >= 0),
  total       numeric(12,2) not null check (total >= 0),
  payment_difference numeric(12,2) not null default 0,         -- money collected minus server total (non-zero = flagged)
  notes       text,
  sold_at     timestamptz not null default now(),              -- when it really happened (may be offline time)
  synced_at   timestamptz not null default now(),              -- when the server received it
  voided_at   timestamptz,
  voided_by   uuid references public.profiles(id),
  void_reason text,
  constraint discount_le_subtotal check (discount <= subtotal)
);
create index sales_sold_at_idx on public.sales (sold_at desc);
create index sales_cashier_idx on public.sales (cashier_id, sold_at desc);
create index sales_shift_idx   on public.sales (shift_id);

alter table public.stock_movements
  add constraint stock_movements_sale_fk foreign key (sale_id) references public.sales(id);

-- Sales can never be deleted, and can only change through void_sale().
create or replace function public.guard_sales_change()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'sales cannot be deleted';
  end if;
  if coalesce(current_setting('app.allow_sale_update', true), '') <> '1' then
    raise exception 'sales can only be changed through void_sale()';
  end if;
  return new;
end $$;
create trigger sales_guard before update or delete on public.sales
  for each row execute function public.guard_sales_change();

create table public.sale_items (
  id           uuid primary key default gen_random_uuid(),
  sale_id      uuid not null references public.sales(id),
  product_id   uuid not null references public.products(id),
  product_name text not null,                     -- snapshot, so renames don't rewrite history
  quantity     integer not null check (quantity > 0),
  unit_price   numeric(12,2) not null,
  unit_cost    numeric(12,2) not null default 0,  -- snapshot, for profit reports
  line_total   numeric(12,2) not null
);
create index sale_items_sale_idx    on public.sale_items (sale_id);
create index sale_items_product_idx on public.sale_items (product_id);
create trigger sale_items_immutable before update or delete on public.sale_items
  for each row execute function public.block_modification();

create table public.payments (
  id                       uuid primary key default gen_random_uuid(),
  kind                     public.payment_kind not null default 'sale',
  sale_id                  uuid references public.sales(id),
  customer_id              uuid references public.customers(id),
  method                   public.payment_method not null,
  amount                   numeric(12,2) not null check (amount > 0),   -- amount applied to the sale (change already removed)
  tendered                 numeric(12,2),                               -- cash handed over, if cash
  status                   public.payment_status not null default 'confirmed',
  reference                text,                                        -- M-Pesa code typed by cashier (until Daraja is integrated)
  mpesa_phone              text,
  mpesa_checkout_request_id text,                                       -- for the future STK push
  mpesa_receipt            text,                                        -- for the future STK push
  created_by               uuid default auth.uid() references public.profiles(id),
  created_at               timestamptz not null default now(),
  constraint payment_target_chk check (
       (kind = 'sale' and sale_id is not null)
    or (kind = 'tab_settlement' and customer_id is not null and sale_id is null and method <> 'tab')
  ),
  constraint tab_needs_customer check (method <> 'tab' or customer_id is not null)
);
create index payments_sale_idx     on public.payments (sale_id);
create index payments_customer_idx on public.payments (customer_id);
create index payments_created_idx  on public.payments (created_at desc);

-- =====================================================================
-- FUNCTIONS THE APP CALLS (supabase.rpc)
-- =====================================================================

-- create_sale(p_sale jsonb)  — IDEMPOTENT. Safe to retry after a dropped connection.
-- Payload:
-- {
--   "id": "<uuid generated on the device>",
--   "device_id": "TAB1", "local_ref": "TAB1-000123",
--   "sold_at": "2026-12-18T20:15:00+03:00",
--   "customer_id": null, "shift_id": null, "notes": null,
--   "discount": 0,                       -- only honoured for manager/owner
--   "items":    [ { "product_id": "<uuid>", "quantity": 2 } ],
--   "payments": [ { "method": "cash", "amount": 600, "tendered": 1000 } ]
-- }
-- Prices are ALWAYS decided by the server (price in force at sold_at); the client cannot set them.
-- If the money collected differs from the server total, the sale is still saved and the
-- difference is stored in sales.payment_difference (+ audit entry) so it can be reviewed.
create or replace function public.create_sale(p_sale jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid       uuid := auth.uid();
  v_role      public.user_role := public.app_role();
  v_id        uuid;
  v_existing  record;
  v_item      jsonb;
  v_pay       jsonb;
  v_prod      record;
  v_qty       integer;
  v_price     numeric(12,2);
  v_cost      numeric(12,2);
  v_subtotal  numeric(12,2) := 0;
  v_discount  numeric(12,2) := 0;
  v_total     numeric(12,2);
  v_pay_sum   numeric(12,2) := 0;
  v_diff      numeric(12,2) := 0;
  v_amount    numeric(12,2);
  v_method    public.payment_method;
  v_status    public.payment_status;
  v_ref       text;
  v_customer  uuid;
  v_shift     uuid;
  v_sold_at   timestamptz;
  v_receipt   bigint;
begin
  if v_role is null then
    raise exception 'not authorised';
  end if;

  v_id := (p_sale->>'id')::uuid;
  if v_id is null then
    raise exception 'sale id is required';
  end if;

  -- idempotency: already saved? return the same answer
  select id, receipt_no, total, status into v_existing from public.sales where id = v_id;
  if found then
    return jsonb_build_object('id', v_existing.id, 'receipt_no', v_existing.receipt_no,
                              'total', v_existing.total, 'status', v_existing.status, 'duplicate', true);
  end if;

  if jsonb_typeof(p_sale->'items') is distinct from 'array' or jsonb_array_length(p_sale->'items') = 0 then
    raise exception 'sale needs at least one item';
  end if;
  if jsonb_typeof(p_sale->'payments') is distinct from 'array' then
    raise exception 'payments are required';
  end if;

  -- when did the sale really happen? (offline sales keep their real time; future times are clamped)
  v_sold_at := coalesce(nullif(p_sale->>'sold_at', '')::timestamptz, now());
  if v_sold_at > now() + interval '5 minutes' then
    v_sold_at := now();
  end if;

  -- pass 1: validate items + compute subtotal from SERVER prices (as of the sale time)
  for v_item in select value from jsonb_array_elements(p_sale->'items') loop
    v_qty := (v_item->>'quantity')::integer;
    if v_qty is null or v_qty <= 0 then
      raise exception 'invalid quantity';
    end if;
    if not exists (select 1 from public.products where id = (v_item->>'product_id')::uuid) then
      raise exception 'unknown product %', v_item->>'product_id';
    end if;
    v_price := public.price_at((v_item->>'product_id')::uuid, v_sold_at);
    v_subtotal := v_subtotal + v_price * v_qty;
  end loop;

  if v_role in ('owner', 'manager') then
    v_discount := coalesce((p_sale->>'discount')::numeric, 0);
  end if;
  if v_discount < 0 or v_discount > v_subtotal then
    raise exception 'invalid discount';
  end if;
  v_total := v_subtotal - v_discount;

  -- pass 1b: validate payments add up to the total
  for v_pay in select value from jsonb_array_elements(p_sale->'payments') loop
    v_amount := (v_pay->>'amount')::numeric;
    if v_amount is null or v_amount <= 0 then
      raise exception 'invalid payment amount';
    end if;
    v_pay_sum := v_pay_sum + v_amount;
  end loop;
  -- The money was already collected, so a sale must never be rejected just because the totals
  -- differ (e.g. an owner changed a price while this tablet was offline). We record what was
  -- really paid, store the difference on the sale, and flag it in the audit log.
  if v_total > 0 and v_pay_sum <= 0 then
    raise exception 'payments are required';
  end if;
  v_diff := v_pay_sum - v_total;

  v_customer := nullif(p_sale->>'customer_id', '')::uuid;
  v_shift    := nullif(p_sale->>'shift_id', '')::uuid;
  if v_shift is not null and not exists (select 1 from public.shifts where id = v_shift) then
    v_shift := null;
  end if;
  if v_shift is null then
    select id into v_shift from public.shifts where opened_by = v_uid and closed_at is null;
  end if;

  insert into public.sales (id, device_id, local_ref, shift_id, cashier_id, customer_id,
                            subtotal, discount, total, payment_difference, notes, sold_at)
  values (v_id, p_sale->>'device_id', p_sale->>'local_ref', v_shift, v_uid, v_customer,
          v_subtotal, v_discount, v_total, v_diff, p_sale->>'notes', v_sold_at)
  returning receipt_no into v_receipt;

  -- pass 2: write items + stock movements
  for v_item in select value from jsonb_array_elements(p_sale->'items') loop
    v_qty := (v_item->>'quantity')::integer;
    select id, name, track_stock into v_prod
    from public.products where id = (v_item->>'product_id')::uuid;
    v_price := public.price_at(v_prod.id, v_sold_at);
    select cost_price into v_cost from public.product_costs where product_id = v_prod.id;

    insert into public.sale_items (sale_id, product_id, product_name, quantity, unit_price, unit_cost, line_total)
    values (v_id, v_prod.id, v_prod.name, v_qty, v_price, coalesce(v_cost, 0), v_price * v_qty);

    if v_prod.track_stock then
      insert into public.stock_movements (product_id, movement_type, quantity, reason, sale_id)
      values (v_prod.id, 'sale', -v_qty, 'Sale #' || v_receipt, v_id);
    end if;
  end loop;

  -- payments
  for v_pay in select value from jsonb_array_elements(p_sale->'payments') loop
    v_method := (v_pay->>'method')::public.payment_method;
    v_ref    := nullif(trim(coalesce(v_pay->>'reference', '')), '');
    if v_method = 'mpesa' and v_ref is null then
      v_status := 'pending';
    else
      v_status := 'confirmed';
    end if;
    insert into public.payments (kind, sale_id, customer_id, method, amount, tendered, status,
                                 reference, mpesa_phone)
    values ('sale', v_id,
            v_customer,
            v_method, (v_pay->>'amount')::numeric, nullif(v_pay->>'tendered', '')::numeric,
            v_status, v_ref, nullif(v_pay->>'mpesa_phone', ''));
  end loop;

  if v_diff <> 0 then
    perform public.write_audit('sale_payment_mismatch', 'sale', v_id::text,
                               jsonb_build_object('server_total', v_total, 'collected', v_pay_sum,
                                                  'difference', v_diff, 'receipt_no', v_receipt));
  end if;

  if v_discount > 0 then
    perform public.write_audit('sale_discount', 'sale', v_id::text,
                               jsonb_build_object('discount', v_discount, 'subtotal', v_subtotal));
  end if;

  return jsonb_build_object('id', v_id, 'receipt_no', v_receipt, 'total', v_total,
                            'status', 'completed', 'duplicate', false);
end $$;

-- void_sale — manager/owner only. Reverses stock, marks payments refunded, logs who/why.
create or replace function public.void_sale(p_sale_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_sale public.sales;
  r record;
begin
  if not public.is_manager() then
    raise exception 'only managers or owners can void sales';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'a reason is required to void a sale';
  end if;

  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then
    raise exception 'sale not found';
  end if;
  if v_sale.status <> 'completed' then
    raise exception 'sale is already voided';
  end if;

  perform set_config('app.allow_sale_update', '1', true);
  update public.sales
     set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
   where id = p_sale_id;
  perform set_config('app.allow_sale_update', '0', true);

  for r in
    select si.product_id, si.quantity
    from public.sale_items si
    join public.products p on p.id = si.product_id
    where si.sale_id = p_sale_id and p.track_stock
  loop
    insert into public.stock_movements (product_id, movement_type, quantity, reason, sale_id)
    values (r.product_id, 'sale_void', r.quantity, 'Void: ' || trim(p_reason), p_sale_id);
  end loop;

  update public.payments set status = 'refunded'
   where sale_id = p_sale_id and status in ('confirmed', 'pending');

  perform public.write_audit('sale_voided', 'sale', p_sale_id::text,
                             jsonb_build_object('reason', trim(p_reason), 'total', v_sale.total,
                                                'receipt_no', v_sale.receipt_no));
  return jsonb_build_object('id', p_sale_id, 'status', 'voided');
end $$;

-- get_receipt — cashiers can only fetch their own sales; managers any. No cost data.
create or replace function public.get_receipt(p_sale_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_sale public.sales;
begin
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then
    raise exception 'sale not found';
  end if;
  if not (public.is_manager() or (public.is_staff() and v_sale.cashier_id = auth.uid())) then
    raise exception 'not authorised';
  end if;
  return jsonb_build_object(
    'id', v_sale.id, 'receipt_no', v_sale.receipt_no, 'status', v_sale.status,
    'sold_at', v_sale.sold_at, 'subtotal', v_sale.subtotal, 'discount', v_sale.discount,
    'total', v_sale.total, 'payment_difference', v_sale.payment_difference,
    'cashier_id', v_sale.cashier_id, 'void_reason', v_sale.void_reason,
    'items', coalesce((select jsonb_agg(jsonb_build_object(
                'name', product_name, 'quantity', quantity,
                'unit_price', unit_price, 'line_total', line_total) order by product_name)
              from public.sale_items where sale_id = p_sale_id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
                'method', method, 'amount', amount, 'tendered', tendered,
                'status', status, 'reference', reference))
              from public.payments where sale_id = p_sale_id), '[]'::jsonb)
  );
end $$;

-- add_stock_movement — manager/owner. Types: opening, restock, spoilage, adjustment.
-- restock/opening are forced positive, spoilage forced negative, adjustment keeps its sign (reason required).
create or replace function public.add_stock_movement(
  p_product_id uuid, p_type public.movement_type, p_quantity integer, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_qty integer;
  v_new integer;
begin
  if not public.is_manager() then
    raise exception 'only managers or owners can change stock';
  end if;
  if p_type not in ('opening', 'restock', 'spoilage', 'adjustment') then
    raise exception 'movement type % is not allowed here', p_type;
  end if;
  if p_quantity is null or p_quantity = 0 then
    raise exception 'quantity must not be zero';
  end if;
  if p_type in ('adjustment', 'spoilage') and (p_reason is null or length(trim(p_reason)) < 3) then
    raise exception 'a reason is required for % movements', p_type;
  end if;
  if not exists (select 1 from public.products where id = p_product_id) then
    raise exception 'unknown product';
  end if;

  v_qty := case p_type
             when 'restock'  then abs(p_quantity)
             when 'opening'  then abs(p_quantity)
             when 'spoilage' then -abs(p_quantity)
             else p_quantity
           end;

  insert into public.stock_movements (product_id, movement_type, quantity, reason)
  values (p_product_id, p_type, v_qty, nullif(trim(coalesce(p_reason, '')), ''));

  if p_type in ('adjustment', 'spoilage') then
    perform public.write_audit('stock_' || p_type::text, 'product', p_product_id::text,
                               jsonb_build_object('quantity', v_qty, 'reason', p_reason));
  end if;

  select quantity into v_new from public.stock_levels where product_id = p_product_id;
  return jsonb_build_object('product_id', p_product_id, 'quantity', v_new);
end $$;

-- stocktake_count — manager/owner types what they physically counted; the system books the difference.
create or replace function public.stocktake_count(p_product_id uuid, p_counted integer, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_current integer;
  v_delta   integer;
begin
  if not public.is_manager() then
    raise exception 'only managers or owners can do a stock count';
  end if;
  if p_counted is null or p_counted < 0 then
    raise exception 'counted quantity must be zero or more';
  end if;
  select quantity into v_current from public.stock_levels where product_id = p_product_id for update;
  if not found then
    raise exception 'unknown product';
  end if;
  v_delta := p_counted - v_current;
  if v_delta <> 0 then
    insert into public.stock_movements (product_id, movement_type, quantity, reason)
    values (p_product_id, 'adjustment', v_delta,
            'Stock count: system ' || v_current || ', counted ' || p_counted ||
            coalesce(' — ' || nullif(trim(p_reason), ''), ''));
    perform public.write_audit('stocktake', 'product', p_product_id::text,
                               jsonb_build_object('system', v_current, 'counted', p_counted, 'delta', v_delta));
  end if;
  return jsonb_build_object('product_id', p_product_id, 'previous', v_current, 'counted', p_counted, 'delta', v_delta);
end $$;

create or replace function public.acknowledge_alert(p_alert_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_manager() then
    raise exception 'only managers or owners can acknowledge alerts';
  end if;
  update public.alerts
     set acknowledged_by = auth.uid(), acknowledged_at = now()
   where id = p_alert_id and acknowledged_at is null;
end $$;

-- open_shift / close_shift — cash-up. Idempotent on the shift id.
create or replace function public.open_shift(p_id uuid, p_opening_float numeric default 0)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_open public.shifts;
begin
  if not public.is_staff() then
    raise exception 'not authorised';
  end if;
  select * into v_open from public.shifts where id = p_id;
  if found then
    return jsonb_build_object('id', v_open.id, 'duplicate', true);
  end if;
  select * into v_open from public.shifts where opened_by = auth.uid() and closed_at is null;
  if found then
    return jsonb_build_object('id', v_open.id, 'duplicate', true);
  end if;
  insert into public.shifts (id, opened_by, opening_float)
  values (coalesce(p_id, gen_random_uuid()), auth.uid(), coalesce(p_opening_float, 0));
  return jsonb_build_object('id', p_id, 'duplicate', false);
end $$;

create or replace function public.close_shift(p_shift_id uuid, p_counted_cash numeric, p_notes text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_shift    public.shifts;
  v_sales    numeric(12,2);
  v_settle   numeric(12,2);
  v_expected numeric(12,2);
begin
  if not public.is_staff() then
    raise exception 'not authorised';
  end if;
  select * into v_shift from public.shifts where id = p_shift_id for update;
  if not found then
    raise exception 'shift not found';
  end if;
  if v_shift.opened_by <> auth.uid() and not public.is_manager() then
    raise exception 'only the cashier who opened the shift (or a manager) can close it';
  end if;
  if v_shift.closed_at is not null then
    -- retry after a lost response: return what was already stored
    return jsonb_build_object('id', p_shift_id, 'expected_cash', v_shift.expected_cash,
                              'counted_cash', v_shift.counted_cash, 'variance', v_shift.variance,
                              'duplicate', true);
  end if;
  if p_counted_cash is null or p_counted_cash < 0 then
    raise exception 'counted cash must be zero or more';
  end if;

  select coalesce(sum(p.amount), 0) into v_sales
  from public.payments p
  join public.sales s on s.id = p.sale_id
  where s.shift_id = p_shift_id and s.status = 'completed'
    and p.kind = 'sale' and p.method = 'cash' and p.status = 'confirmed';

  select coalesce(sum(p.amount), 0) into v_settle
  from public.payments p
  where p.kind = 'tab_settlement' and p.method = 'cash' and p.status = 'confirmed'
    and p.created_by = v_shift.opened_by and p.created_at >= v_shift.opened_at;

  v_expected := v_shift.opening_float + v_sales + v_settle;

  update public.shifts
     set closed_at = now(), closed_by = auth.uid(), expected_cash = v_expected,
         counted_cash = p_counted_cash, variance = p_counted_cash - v_expected, notes = p_notes
   where id = p_shift_id;

  return jsonb_build_object('id', p_shift_id, 'expected_cash', v_expected,
                            'counted_cash', p_counted_cash, 'variance', p_counted_cash - v_expected);
end $$;

-- record_tab_payment — a customer pays off (part of) their tab.
create or replace function public.record_tab_payment(
  p_customer_id uuid, p_amount numeric, p_method public.payment_method,
  p_reference text default null, p_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id  uuid;
  v_ref text := nullif(trim(coalesce(p_reference, '')), '');
begin
  if not public.is_staff() then
    raise exception 'not authorised';
  end if;
  -- idempotent: the client sends its own id, so a retry cannot settle the tab twice
  if p_id is not null and exists (select 1 from public.payments where id = p_id) then
    return jsonb_build_object('id', p_id, 'duplicate', true);
  end if;
  if p_method = 'tab' then
    raise exception 'cannot settle a tab with a tab';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be positive';
  end if;
  insert into public.payments (id, kind, customer_id, method, amount, status, reference)
  values (coalesce(p_id, gen_random_uuid()), 'tab_settlement', p_customer_id, p_method, p_amount,
          case when p_method = 'mpesa' and v_ref is null then 'pending'::public.payment_status
               else 'confirmed'::public.payment_status end,
          v_ref)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'duplicate', false);
end $$;

-- get_customer_balances — who owes what (staff can see; payments table itself is manager-only)
create or replace function public.get_customer_balances()
returns table (customer_id uuid, customer_name text, customer_phone text,
               tab_total numeric, paid_total numeric, balance numeric)
language sql stable security definer set search_path = public as $$
  select t.id, t.name, t.phone, t.tab_total, t.paid_total, t.tab_total - t.paid_total
  from (
    select c.id, c.name, c.phone,
           coalesce(sum(p.amount) filter (where p.kind = 'sale' and p.method = 'tab' and p.status = 'confirmed'), 0) as tab_total,
           coalesce(sum(p.amount) filter (where p.kind = 'tab_settlement' and p.status = 'confirmed'), 0)            as paid_total
    from public.customers c
    left join public.payments p on p.customer_id = c.id
    where public.is_staff() and c.is_active
    group by c.id, c.name, c.phone
  ) t
$$;

-- =====================================================================
-- REPORT VIEWS (security_invoker: they obey the caller's RLS)
-- =====================================================================
create or replace view public.v_stock_overview with (security_invoker = true) as
select p.id as product_id, p.name, p.sku, p.barcode, p.category_id, c.name as category,
       p.unit, p.price, p.track_stock, p.low_stock_threshold, p.is_active,
       coalesce(sl.quantity, 0) as quantity,
       case when not p.track_stock                  then 'untracked'
            when coalesce(sl.quantity, 0) <= 0      then 'out'
            when coalesce(sl.quantity, 0) <= p.low_stock_threshold then 'low'
            else 'ok' end as stock_status
from public.products p
left join public.categories  c  on c.id = p.category_id
left join public.stock_levels sl on sl.product_id = p.id;

create or replace view public.v_daily_sales with (security_invoker = true) as
select (s.sold_at at time zone 'Africa/Nairobi')::date as day,
       count(*)  filter (where s.status = 'completed')                    as sales_count,
       coalesce(sum(s.total)    filter (where s.status = 'completed'), 0) as revenue,
       coalesce(sum(s.discount) filter (where s.status = 'completed'), 0) as discounts,
       count(*)  filter (where s.status = 'voided')                       as voided_count,
       coalesce(sum(s.total)    filter (where s.status = 'voided'), 0)    as voided_total
from public.sales s
group by 1;

create or replace view public.v_sales_by_method with (security_invoker = true) as
select (s.sold_at at time zone 'Africa/Nairobi')::date as day,
       p.method, sum(p.amount) as amount, count(*) as payments_count
from public.payments p
join public.sales s on s.id = p.sale_id
where p.kind = 'sale' and s.status = 'completed' and p.status in ('confirmed', 'pending')
group by 1, 2;

create or replace view public.v_product_performance with (security_invoker = true) as
select (s.sold_at at time zone 'Africa/Nairobi')::date as day,
       si.product_id, si.product_name,
       sum(si.quantity)   as units_sold,
       sum(si.line_total) as revenue,
       sum(si.line_total - si.unit_cost * si.quantity) as profit
from public.sale_items si
join public.sales s on s.id = si.sale_id
where s.status = 'completed'
group by 1, 2, 3;

-- =====================================================================
-- ROW LEVEL SECURITY
-- =====================================================================
alter table public.profiles           enable row level security;
alter table public.settings           enable row level security;
alter table public.categories         enable row level security;
alter table public.products           enable row level security;
alter table public.product_costs      enable row level security;
alter table public.product_price_history enable row level security;
alter table public.stock_levels       enable row level security;
alter table public.stock_movements    enable row level security;
alter table public.alerts             enable row level security;
alter table public.customers          enable row level security;
alter table public.shifts             enable row level security;
alter table public.sales              enable row level security;
alter table public.sale_items         enable row level security;
alter table public.payments           enable row level security;
alter table public.audit_log          enable row level security;

create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth_key   text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;

-- profiles
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_manager());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_owner())
  with check (id = auth.uid() or public.is_owner());

-- settings
create policy settings_select on public.settings for select to authenticated using (public.is_staff());
create policy settings_write  on public.settings for all    to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- catalogue
create policy categories_select on public.categories for select to authenticated using (public.is_staff());
create policy categories_write  on public.categories for all    to authenticated
  using (public.is_manager()) with check (public.is_manager());

create policy products_select on public.products for select to authenticated using (public.is_staff());
create policy products_insert on public.products for insert to authenticated with check (public.is_manager());
create policy products_update on public.products for update to authenticated
  using (public.is_manager()) with check (public.is_manager());

create policy price_history_select on public.product_price_history for select to authenticated
  using (public.is_manager());

create policy product_costs_all on public.product_costs for all to authenticated
  using (public.is_manager()) with check (public.is_manager());

-- stock (writes only through functions/triggers)
create policy stock_levels_select    on public.stock_levels    for select to authenticated using (public.is_staff());
create policy stock_movements_select on public.stock_movements for select to authenticated using (public.is_manager());
create policy alerts_select          on public.alerts          for select to authenticated using (public.is_manager());

-- customers
create policy customers_select on public.customers for select to authenticated using (public.is_staff());
create policy customers_insert on public.customers for insert to authenticated with check (public.is_staff());
create policy customers_update on public.customers for update to authenticated
  using (public.is_manager()) with check (public.is_manager());

-- shifts (writes only through open_shift / close_shift)
create policy shifts_select on public.shifts for select to authenticated
  using (public.is_manager() or (public.is_staff() and opened_by = auth.uid()));

-- sales (writes only through create_sale / void_sale)
create policy sales_select on public.sales for select to authenticated
  using (public.is_manager() or (public.is_staff() and cashier_id = auth.uid()));
create policy sale_items_select on public.sale_items for select to authenticated using (public.is_manager());
create policy payments_select   on public.payments   for select to authenticated using (public.is_manager());

-- audit: owner reads, nobody writes directly
create policy audit_select on public.audit_log for select to authenticated using (public.is_owner());

-- push subscriptions: each user manages their own
create policy push_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- =====================================================================
-- PERMISSIONS
-- =====================================================================
revoke all on all tables    in schema public from anon;
revoke all on all functions in schema public from anon;
revoke execute on all functions in schema public from public;
grant  execute on all functions in schema public to authenticated, service_role;

-- =====================================================================
-- REALTIME (live dashboards / live low-stock banner)
-- =====================================================================
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.alerts, public.stock_levels,
                                                  public.products, public.sales;
  end if;
end $$;

-- =====================================================================
-- DONE. Next steps (see README.md):
--   1. Sign up your OWNER account in the app/Auth tab (first account = owner).
--   2. Turn off public sign-ups: Auth > Providers/Settings > "Allow new users to sign up" OFF.
--   3. Deploy Edge Functions and add the Database Webhook for the alerts table.
-- =====================================================================
