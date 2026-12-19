/**
 * Hand-written TypeScript mirror of `supabase/schema.sql` (source of truth).
 * Do not invent columns here: every field below exists in the schema.
 *
 * Notes:
 * - Postgres `numeric(12,2)` arrives from PostgREST as a JSON number (e.g. 300.5).
 *   Use `toCents()` from `@/lib/money` before doing arithmetic.
 * - `timestamptz` columns arrive as ISO-8601 strings.
 * - `bigint` arrives as a JSON number (fine for receipt numbers).
 */

// ---------- ENUMS -----------------------------------------------------
export type UserRole = 'owner' | 'manager' | 'cashier';
export type MovementType = 'opening' | 'restock' | 'sale' | 'sale_void' | 'spoilage' | 'adjustment';
export type SaleStatus = 'completed' | 'voided';
export type PaymentMethod = 'cash' | 'mpesa' | 'card' | 'tab';
export type PaymentStatus = 'pending' | 'confirmed' | 'failed' | 'refunded';
export type PaymentKind = 'sale' | 'tab_settlement';
export type AlertType = 'low_stock' | 'out_of_stock';
export type StockStatus = 'ok' | 'low' | 'out' | 'untracked';

export const USER_ROLES: readonly UserRole[] = ['owner', 'manager', 'cashier'];
export const PAYMENT_METHODS: readonly PaymentMethod[] = ['cash', 'mpesa', 'card', 'tab'];
export const MOVEMENT_TYPES: readonly MovementType[] = [
  'opening',
  'restock',
  'sale',
  'sale_void',
  'spoilage',
  'adjustment',
];

// ---------- JSON ------------------------------------------------------
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

// ---------- TABLE ROWS ------------------------------------------------
// profiles
export interface ProfileRow {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  role: UserRole;
  is_active: boolean;
  notify_low_stock: boolean;
  created_at: string;
}

// settings
export interface SettingRow {
  key: string;
  value: JsonValue;
  updated_at: string;
}

// categories
export interface CategoryRow {
  id: string;
  name: string;
  sort_order: number;
  created_at: string;
}

// products
export interface ProductRow {
  id: string;
  category_id: string | null;
  name: string;
  sku: string | null;
  barcode: string | null;
  unit: string;
  price: number;
  track_stock: boolean;
  low_stock_threshold: number;
  is_active: boolean;
  image_url: string | null;
  created_at: string;
  updated_at: string;
}

// product_costs (manager+ only)
export interface ProductCostRow {
  product_id: string;
  cost_price: number;
  updated_at: string;
}

// product_price_history (manager+ only)
export interface ProductPriceHistoryRow {
  id: string;
  product_id: string;
  price: number;
  effective_from: string;
}

// stock_levels
export interface StockLevelRow {
  product_id: string;
  quantity: number;
  updated_at: string;
}

// stock_movements (append-only)
export interface StockMovementRow {
  id: string;
  product_id: string;
  movement_type: MovementType;
  quantity: number;
  reason: string | null;
  sale_id: string | null;
  created_by: string | null;
  created_at: string;
}

// alerts
export interface AlertRow {
  id: string;
  alert_type: AlertType;
  product_id: string;
  quantity_at_time: number;
  threshold_at_time: number;
  created_at: string;
  processed_at: string | null;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
}

// customers
export interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
}

// shifts
export interface ShiftRow {
  id: string;
  opened_by: string;
  opened_at: string;
  opening_float: number;
  closed_at: string | null;
  closed_by: string | null;
  expected_cash: number | null;
  counted_cash: number | null;
  variance: number | null;
  notes: string | null;
}

// sales (append-only; changed only via void_sale)
export interface SaleRow {
  id: string;
  receipt_no: number;
  device_id: string | null;
  local_ref: string | null;
  shift_id: string | null;
  cashier_id: string;
  customer_id: string | null;
  status: SaleStatus;
  subtotal: number;
  discount: number;
  total: number;
  /** Money collected minus the server total (non-zero = flagged price mismatch). */
  payment_difference: number;
  notes: string | null;
  sold_at: string;
  synced_at: string;
  voided_at: string | null;
  voided_by: string | null;
  void_reason: string | null;
}

// sale_items (append-only)
export interface SaleItemRow {
  id: string;
  sale_id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  unit_cost: number;
  line_total: number;
}

// payments
export interface PaymentRow {
  id: string;
  kind: PaymentKind;
  sale_id: string | null;
  customer_id: string | null;
  method: PaymentMethod;
  amount: number;
  tendered: number | null;
  status: PaymentStatus;
  reference: string | null;
  mpesa_phone: string | null;
  mpesa_checkout_request_id: string | null;
  mpesa_receipt: string | null;
  created_by: string | null;
  created_at: string;
}

// audit_log (append-only; owner read only)
export interface AuditLogRow {
  id: number;
  actor_id: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  details: JsonObject;
  created_at: string;
}

// push_subscriptions (own rows only)
export interface PushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth_key: string;
  user_agent: string | null;
  created_at: string;
}

// ---------- REPORT VIEWS ----------------------------------------------
// v_stock_overview
export interface StockOverviewRow {
  product_id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  category_id: string | null;
  category: string | null;
  unit: string;
  price: number;
  track_stock: boolean;
  low_stock_threshold: number;
  is_active: boolean;
  quantity: number;
  stock_status: StockStatus;
}

// v_daily_sales
export interface DailySalesRow {
  day: string; // YYYY-MM-DD in Africa/Nairobi
  sales_count: number;
  revenue: number;
  discounts: number;
  voided_count: number;
  voided_total: number;
}

// v_sales_by_method
export interface SalesByMethodRow {
  day: string;
  method: PaymentMethod;
  amount: number;
  payments_count: number;
}

// v_product_performance
export interface ProductPerformanceRow {
  day: string;
  product_id: string;
  product_name: string;
  units_sold: number;
  revenue: number;
  profit: number;
}

// ---------- RPC ARG / RETURN TYPES ------------------------------------

/** `create_sale(p_sale jsonb)` payload. Client must NOT send prices. */
export interface CreateSalePayload {
  id: string;
  device_id: string;
  local_ref: string;
  sold_at: string;
  customer_id: string | null;
  shift_id: string | null;
  notes: string | null;
  discount: number;
  items: CreateSaleItemPayload[];
  payments: CreateSalePaymentPayload[];
}

export interface CreateSaleItemPayload {
  product_id: string;
  quantity: number;
}

export interface CreateSalePaymentPayload {
  method: PaymentMethod;
  amount: number; // amount applied to the sale (change NOT included)
  tendered?: number; // cash handed over
  reference?: string; // M-Pesa confirmation code typed by cashier
  mpesa_phone?: string;
}

/** `create_sale` return (jsonb). */
export interface CreateSaleResult {
  id: string;
  receipt_no: number;
  total: number;
  status: SaleStatus;
  duplicate: boolean;
}

/** `void_sale(p_sale_id, p_reason)` return (jsonb). */
export interface VoidSaleResult {
  id: string;
  status: 'voided';
}

/** `get_receipt(p_sale_id)` return (jsonb). */
export interface ReceiptResult {
  id: string;
  receipt_no: number;
  status: SaleStatus;
  sold_at: string;
  subtotal: number;
  discount: number;
  total: number;
  /** Money collected minus the server total (non-zero = flagged price mismatch). */
  payment_difference: number;
  cashier_id: string;
  void_reason: string | null;
  items: ReceiptResultItem[];
  payments: ReceiptResultPayment[];
}

export interface ReceiptResultItem {
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface ReceiptResultPayment {
  method: PaymentMethod;
  amount: number;
  tendered: number | null;
  status: PaymentStatus;
  reference: string | null;
}

/** `add_stock_movement(p_product_id, p_type, p_quantity, p_reason)` return. */
export interface AddStockMovementResult {
  product_id: string;
  quantity: number;
}

/** `stocktake_count(p_product_id, p_counted, p_reason)` return. */
export interface StocktakeResult {
  product_id: string;
  previous: number;
  counted: number;
  delta: number;
}

/** `open_shift(p_id, p_opening_float)` return. */
export interface OpenShiftResult {
  id: string;
  duplicate: boolean;
}

/** `close_shift(p_shift_id, p_counted_cash, p_notes)` return. */
export interface CloseShiftResult {
  id: string;
  expected_cash: number;
  counted_cash: number;
  variance: number;
}

/** `record_tab_payment(p_customer_id, p_amount, p_method, p_reference, p_id)` return. */
export interface RecordTabPaymentResult {
  id: string;
}

/** `get_customer_balances()` row. */
export interface CustomerBalanceRow {
  customer_id: string;
  customer_name: string;
  customer_phone: string | null;
  tab_total: number;
  paid_total: number;
  balance: number;
}

/** Table names exposed by PostgREST (for typed helpers). */
export type TableName =
  | 'profiles'
  | 'settings'
  | 'categories'
  | 'products'
  | 'product_costs'
  | 'product_price_history'
  | 'stock_levels'
  | 'stock_movements'
  | 'alerts'
  | 'customers'
  | 'shifts'
  | 'sales'
  | 'sale_items'
  | 'payments'
  | 'audit_log'
  | 'push_subscriptions';

export type ViewName =
  | 'v_stock_overview'
  | 'v_daily_sales'
  | 'v_sales_by_method'
  | 'v_product_performance';

export type RpcName =
  | 'create_sale'
  | 'void_sale'
  | 'get_receipt'
  | 'add_stock_movement'
  | 'stocktake_count'
  | 'acknowledge_alert'
  | 'open_shift'
  | 'close_shift'
  | 'record_tab_payment'
  | 'get_customer_balances'
  | 'recalculate_stock_levels';
