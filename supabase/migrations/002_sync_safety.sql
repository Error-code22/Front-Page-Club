-- =====================================================================
-- MIGRATION 002 — sync safety fixes.  Run ONCE in Supabase SQL Editor on a project
-- that already ran the original schema.sql.  (Fresh installs: schema.sql already has this.)
--   1. create_sale no longer rejects a sale whose collected money differs from the server
--      total (price changed while a tablet was offline); it records the difference instead.
--   2. record_tab_payment is idempotent (client id), so retries can't double-settle a tab.
--   3. close_shift is idempotent (a retry returns the stored result instead of an error).
-- =====================================================================
alter table public.sales add column if not exists payment_difference numeric(12,2) not null default 0;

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

-- new signature (adds optional p_id) -> drop the old one first so there is no ambiguity
drop function if exists public.record_tab_payment(uuid, numeric, public.payment_method, text);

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

-- keep the same permissions as the rest of the schema
revoke execute on all functions in schema public from public, anon;
grant  execute on all functions in schema public to authenticated, service_role;
