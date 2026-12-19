/**
 * Shared app-level (non-DB) types: cart, outbox, local sales, receipts,
 * auth context, settings & sync status. Frozen in Phase 0 (docs/CONTRACTS.md).
 */
import type {
  CreateSalePayload,
  JsonValue,
  PaymentMethod,
  PaymentStatus,
  SaleStatus,
  UserRole,
} from './db';

// ---------- CART ------------------------------------------------------
export interface CartLine {
  productId: string;
  name: string;
  /** Price in integer cents (cached client price, for the cashier's convenience only). */
  unitPriceCents: number;
  quantity: number;
  unit: string;
  trackStock: boolean;
}

export interface CartState {
  lines: CartLine[];
  payments: PaymentDraft[];
  discountCents: number;
  discountNote: string;
  customerId: string | null;
  customerName: string | null;
  notes: string;
}

export const EMPTY_CART: CartState = {
  lines: [],
  discountCents: 0,
  discountNote: '',
  customerId: null,
  customerName: null,
  notes: '',
  payments: [],
};

export interface HeldCart {
  id: string;
  label: string;
  cart: CartState;
  createdAt: string;
}

// ---------- PAYMENTS / SALES ------------------------------------------
export interface PaymentDraft {
  method: PaymentMethod;
  /** Amount applied to the sale, in cents (change NOT included). */
  amountCents: number;
  /** Cash handed over by the customer, in cents (cash only). */
  tenderedCents?: number | null;
  /** M-Pesa confirmation code (optional: empty => pending). */
  reference?: string | null;
  /** Optional M-Pesa phone number. */
  mpesaPhone?: string | null;
}

/** Input for `enqueueCreateSale()` — amounts are in integer cents. */
export interface CreateSaleInput {
  lines: CartLine[];
  discountCents: number;
  payments: PaymentDraft[];
  customerId?: string | null;
  customerName?: string | null;
  /** Optional: if omitted the outbox uses the device's locally tracked open shift. */
  shiftId?: string | null;
  notes?: string | null;
  /** Role of the cashier making the sale (discount is honoured for manager/owner only). */
  cashierRole: UserRole;
}

// ---------- OUTBOX ----------------------------------------------------
export type OutboxType =
  | 'create_sale'
  | 'open_shift'
  | 'close_shift'
  | 'add_customer'
  | 'record_tab_payment';

export type OutboxStatus = 'pending' | 'sending' | 'failed';

export interface OutboxItem {
  id: string;
  type: OutboxType;
  /** Raw payload — validated with zod right before sending (corrupt payloads become `failed`). */
  payload: unknown;
  status: OutboxStatus;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  nextAttemptAt: string;
  /** User who created the item (cashiers only see their own items on the device). */
  actorId: string | null;
}

export interface OpenShiftPayload {
  id: string;
  opening_float_cents: number;
  opened_at: string;
}

export interface CloseShiftPayload {
  shift_id: string;
  counted_cash_cents: number;
  notes: string | null;
}

export interface AddCustomerPayload {
  id: string;
  name: string;
  phone: string | null;
  created_at: string;
}

export interface RecordTabPaymentPayload {
  /** Client-generated id = idempotency key (a retry can never settle the tab twice). */
  id?: string;
  customer_id: string;
  amount_cents: number;
  method: 'cash' | 'mpesa' | 'card';
  reference: string | null;
  created_at: string;
}

/** Local copy of every sale created on this device (for offline receipts & "today's sales"). */
export interface LocalSale {
  id: string;
  localRef: string;
  deviceId: string;
  /** Exact payload queued for `create_sale` (snapshot). */
  payload: CreateSalePayload;
  /** Display snapshot of the cart lines at sale time (client cached prices in cents). */
  lines: CartLine[];
  payments: PaymentDraft[];
  localSubtotalCents: number;
  discountCents: number;
  localTotalCents: number;
  changeCents: number;
  serverReceiptNo: number | null;
  serverTotalCents: number | null;
  synced: boolean;
  failed: boolean;
  syncError: string | null;
  createdAt: string;
  soldAt: string;
  cashierId: string | null;
  cashierName: string | null;
  customerId: string | null;
  customerName: string | null;
  notes: string | null;
}

// ---------- SHIFTS ----------------------------------------------------
export interface OpenShiftMeta {
  id: string;
  openedAt: string;
  openingFloatCents: number;
}

export interface CloseShiftResultMeta {
  shiftId: string;
  expectedCents: number;
  countedCents: number;
  varianceCents: number;
  syncedAt: string;
}

// ---------- RECEIPTS --------------------------------------------------
export interface ReceiptLine {
  name: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export interface ReceiptPayment {
  method: PaymentMethod;
  amountCents: number;
  tenderedCents?: number | null;
  status?: PaymentStatus;
  reference?: string | null;
}

export type PaperWidth = '58' | '80';

export interface ReceiptData {
  saleId: string;
  localRef: string | null;
  receiptNo: number | null;
  status: SaleStatus;
  soldAt: string;
  cashierName: string | null;
  clubName: string;
  footer: string;
  lines: ReceiptLine[];
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  /** Manager/owner only: payment difference in cents, when known (server sales). */
  paymentDifferenceCents?: number | null;
  payments: ReceiptPayment[];
  changeCents: number;
  voidReason?: string | null;
  synced?: boolean;
}

// ---------- AUTH ------------------------------------------------------
export interface CachedProfile {
  userId: string;
  role: UserRole;
  fullName: string;
  email: string | null;
  isActive: boolean;
  notifyLowStock: boolean;
}

export interface AuthContextValue {
  status: 'loading' | 'signed_out' | 'signed_in';
  profile: CachedProfile | null;
  role: UserRole | null;
  isManager: boolean;
  isOwner: boolean;
  /** True when the inactivity lock is engaged; render <LockScreen />. */
  locked: boolean;
  /** Message shown on the login screen (e.g. "account deactivated"). */
  notice: string | null;
  clearNotice(): void;
  signIn(email: string, password: string): Promise<{ error: string | null }>;
  signOut(): Promise<void>;
  refreshProfile(): Promise<void>;
  unlock(password: string): Promise<{ ok: boolean; error?: string }>;
}

// ---------- SETTINGS / PREFERENCES ------------------------------------
export interface AppSettings {
  clubName: string;
  currency: string;
  timezone: string;
  receiptFooter: string;
  defaultLowStockThreshold: number;
  requireOpenShift: boolean;
  autoLockMinutes: number;
}

export interface DevicePreferences {
  receiptPaperWidth: PaperWidth;
  soundEnabled: boolean;
  theme: 'dark' | 'light';
}

// ---------- SYNC ------------------------------------------------------
export interface SyncStatus {
  online: boolean;
  syncing: boolean;
  /** Outbox items still waiting to sync (status pending or sending). */
  pendingCount: number;
  /** Outbox items permanently rejected (status failed). */
  failedCount: number;
  /** LocalSales created on this device not yet confirmed by the server. */
  unsyncedSalesCount: number;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface SyncNowResult {
  ok: boolean;
  error?: string;
}

// ---------- DEXIE META -------------------------------------------------
export interface MetaRow {
  key: string;
  value: unknown;
}

export type SettingValue = JsonValue;
