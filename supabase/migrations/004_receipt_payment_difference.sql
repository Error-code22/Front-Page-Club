-- =====================================================================
-- MIGRATION 004 — get_receipt returns payment_difference.
-- Run ONCE in Supabase SQL Editor on a project created BEFORE this change.
-- (Fresh installs: schema.sql already includes this.)
--
-- The receipt viewer shows a "Price mismatch" badge (manager/owner only)
-- using sales.payment_difference. This replaces get_receipt with the same
-- body plus the new field; permissions and RLS behaviour are unchanged.
-- =====================================================================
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
