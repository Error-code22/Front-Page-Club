/**
 * Offline outbox enqueue API. Every write is one Dexie transaction
 * (domain row + outbox item + meta) and NEVER awaits the network.
 */
import { db } from '@/db/dexie';
import { META, getCachedProfile, getDeviceId, getMeta } from '@/db/meta';
import { AppError } from '@/lib/errors';
import { formatLocalRef, uuid } from '@/lib/ids';
import {
  computeDiscountCents,
  computeSubtotalCents,
  computeTotalCents,
  fromCents,
  paymentsTotalCents,
} from '@/lib/money';
import { nowIso } from '@/lib/time';
import { notifyStatusChanged } from './internalState';
import { createSalePayloadSchema } from './payloads';
import type { CreateSalePaymentPayload, CreateSalePayload, CustomerRow } from '@/types/db';
import type {
  AddCustomerPayload,
  CloseShiftPayload,
  CreateSaleInput,
  LocalSale,
  OpenShiftMeta,
  OpenShiftPayload,
  OutboxItem,
  OutboxType,
  RecordTabPaymentPayload,
} from '@/types/domain';

export const OUTBOX_CHANGED_EVENT = 'fpc:outbox-changed';

export interface CreateSaleEnqueueResult {
  sale: LocalSale;
  outboxItem: OutboxItem;
}

// ---------- helpers ------------------------------------------------------
function fail(message: string): never {
  throw new AppError(message, 'VALIDATION');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isOpenShiftMeta(value: unknown): value is OpenShiftMeta {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.openedAt === 'string' &&
    typeof value.openingFloatCents === 'number'
  );
}

function dispatchOutboxChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT));
  }
  notifyStatusChanged();
}

function makeOutboxItem(
  type: OutboxType,
  payload: unknown,
  at: string,
  actorId: string | null,
): OutboxItem {
  return {
    id: uuid(),
    type,
    payload,
    status: 'pending',
    attempts: 0,
    lastError: null,
    createdAt: at,
    nextAttemptAt: at,
    actorId,
  };
}

// ---------- create_sale --------------------------------------------------
export async function enqueueCreateSale(input: CreateSaleInput): Promise<CreateSaleEnqueueResult> {
  const deviceId = await getDeviceId();
  const profile = await getCachedProfile();
  const rawCounter = await getMeta<unknown>(META.saleCounter, 0);
  const counter =
    typeof rawCounter === 'number' && Number.isFinite(rawCounter)
      ? Math.max(0, Math.floor(rawCounter))
      : 0;
  const rawOpenShift = await getMeta<unknown>(META.openShift, null);
  const openShift = isOpenShiftMeta(rawOpenShift) ? rawOpenShift : null;

  if (input.lines.length === 0) fail('Add at least one item to the sale.');
  for (const line of input.lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 999) {
      fail('Quantity must be a whole number between 1 and 999.');
    }
  }
  for (const payment of input.payments) {
    if (!Number.isInteger(payment.amountCents) || payment.amountCents <= 0) {
      fail('Payment amounts must be positive.');
    }
    if (payment.method === 'cash') {
      if (payment.tenderedCents != null && payment.tenderedCents < payment.amountCents) {
        fail('Cash tendered must be at least the amount paid.');
      }
    }
    if (payment.method === 'tab' && !isNonEmpty(input.customerId)) {
      fail('A customer is required for a tab sale.');
    }
  }

  const subtotalCents = computeSubtotalCents(input.lines);
  const mayDiscount = input.cashierRole === 'owner' || input.cashierRole === 'manager';
  const discountCents = mayDiscount ? computeDiscountCents(subtotalCents, input.discountCents) : 0;
  const totalCents = computeTotalCents(subtotalCents, discountCents);
  const notes = input.notes?.trim() || null;

  if (discountCents > 0 && (notes === null || notes.length < 3)) {
    fail('A note (at least 3 characters) is required for a discount.');
  }
  if (paymentsTotalCents(input.payments) !== totalCents) {
    fail('Payments do not add up to the sale total.');
  }

  // Aggregate quantities by product_id, keeping first-appearance (cart) order.
  const quantityByProduct = new Map<string, number>();
  for (const line of input.lines) {
    quantityByProduct.set(
      line.productId,
      (quantityByProduct.get(line.productId) ?? 0) + line.quantity,
    );
  }
  const items: CreateSalePayload['items'] = Array.from(
    quantityByProduct,
    ([product_id, quantity]) => ({ product_id, quantity }),
  );

  const payments: CreateSalePaymentPayload[] = input.payments.map((payment) => {
    const out: CreateSalePaymentPayload = {
      method: payment.method,
      amount: fromCents(payment.amountCents),
    };
    if (payment.method === 'cash' && payment.tenderedCents != null) {
      out.tendered = fromCents(payment.tenderedCents);
    }
    const reference = payment.reference?.trim();
    if (reference) out.reference = reference;
    const mpesaPhone = payment.mpesaPhone?.trim();
    if (mpesaPhone) out.mpesa_phone = mpesaPhone;
    return out;
  });

  const soldAt = new Date().toISOString();
  const id = uuid();
  const localRef = formatLocalRef(deviceId, counter + 1);
  const payload: CreateSalePayload = {
    id,
    device_id: deviceId,
    local_ref: localRef,
    sold_at: soldAt,
    customer_id: input.customerId ?? null,
    shift_id: input.shiftId ?? openShift?.id ?? null,
    notes,
    discount: fromCents(discountCents),
    items,
    payments,
  };

  const parsed = createSalePayloadSchema.safeParse(payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    fail(issue ? `Invalid sale: ${issue.message}` : 'Invalid sale.');
  }

  let changeCents = 0;
  for (const payment of input.payments) {
    if (payment.method === 'cash') {
      changeCents += Math.max(0, (payment.tenderedCents ?? 0) - payment.amountCents);
    }
  }

  const sale: LocalSale = {
    id,
    localRef,
    deviceId,
    payload,
    lines: input.lines.map((line) => ({ ...line })),
    payments: input.payments.map((payment) => ({ ...payment })),
    localSubtotalCents: subtotalCents,
    discountCents,
    localTotalCents: totalCents,
    changeCents,
    serverReceiptNo: null,
    serverTotalCents: null,
    synced: false,
    failed: false,
    syncError: null,
    createdAt: soldAt,
    soldAt,
    cashierId: profile?.userId ?? null,
    cashierName: profile?.fullName ?? null,
    customerId: input.customerId ?? null,
    customerName: input.customerName ?? null,
    notes,
  };
  const outboxItem = makeOutboxItem('create_sale', payload, soldAt, profile?.userId ?? null);

  await db.transaction('rw', db.localSales, db.outbox, db.meta, async () => {
    await db.localSales.put(sale);
    await db.outbox.put(outboxItem);
    await db.meta.put({ key: META.saleCounter, value: counter + 1 });
  });

  dispatchOutboxChanged();
  return { sale, outboxItem };
}

function isNonEmpty(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

// ---------- open_shift / close_shift -------------------------------------
export async function enqueueOpenShift(openingFloatCents: number): Promise<string> {
  if (!Number.isInteger(openingFloatCents) || openingFloatCents < 0) {
    fail('Opening float must be zero or more.');
  }
  const profile = await getCachedProfile();
  const id = uuid();
  const openedAt = nowIso();
  const payload: OpenShiftPayload = {
    id,
    opening_float_cents: openingFloatCents,
    opened_at: openedAt,
  };
  const meta: OpenShiftMeta = { id, openedAt, openingFloatCents };
  const item = makeOutboxItem('open_shift', payload, openedAt, profile?.userId ?? null);

  await db.transaction('rw', db.meta, db.outbox, async () => {
    await db.meta.put({ key: META.openShift, value: meta });
    await db.outbox.put(item);
  });

  dispatchOutboxChanged();
  return id;
}

export async function enqueueCloseShift(
  shiftId: string,
  countedCashCents: number,
  notes: string | null,
): Promise<void> {
  if (!isNonEmpty(shiftId)) fail('Shift id is required.');
  if (!Number.isInteger(countedCashCents) || countedCashCents < 0) {
    fail('Counted cash must be zero or more.');
  }
  const profile = await getCachedProfile();
  const at = nowIso();
  const payload: CloseShiftPayload = {
    shift_id: shiftId.trim(),
    counted_cash_cents: countedCashCents,
    notes: notes?.trim() || null,
  };
  const item = makeOutboxItem('close_shift', payload, at, profile?.userId ?? null);

  await db.transaction('rw', db.meta, db.outbox, async () => {
    await db.meta.delete(META.openShift);
    await db.outbox.put(item);
  });

  dispatchOutboxChanged();
}

// ---------- add_customer -------------------------------------------------
export async function enqueueAddCustomer(name: string, phone: string | null): Promise<CustomerRow> {
  const trimmedName = name.trim();
  if (trimmedName === '') fail('Customer name is required.');
  const profile = await getCachedProfile();
  const at = nowIso();
  const row: CustomerRow = {
    id: uuid(),
    name: trimmedName,
    phone: phone?.trim() || null,
    notes: null,
    is_active: true,
    created_at: at,
  };
  const payload: AddCustomerPayload = {
    id: row.id,
    name: row.name,
    phone: row.phone,
    created_at: row.created_at,
  };
  const item = makeOutboxItem('add_customer', payload, at, profile?.userId ?? null);

  await db.transaction('rw', db.customers, db.outbox, async () => {
    await db.customers.put(row);
    await db.outbox.put(item);
  });

  dispatchOutboxChanged();
  return row;
}

// ---------- record_tab_payment -------------------------------------------
const TAB_PAYMENT_METHODS = ['cash', 'mpesa', 'card'] as const;

export async function enqueueRecordTabPayment(input: {
  customerId: string;
  amountCents: number;
  method: 'cash' | 'mpesa' | 'card';
  reference?: string | null;
}): Promise<void> {
  if (!isNonEmpty(input.customerId)) fail('A customer is required.');
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    fail('Payment amount must be positive.');
  }
  if (!(TAB_PAYMENT_METHODS as readonly string[]).includes(input.method)) {
    fail('A tab cannot be settled with a tab.');
  }
  const profile = await getCachedProfile();
  const at = nowIso();
  const payload: RecordTabPaymentPayload = {
    id: uuid(),
    customer_id: input.customerId.trim(),
    amount_cents: input.amountCents,
    method: input.method,
    reference: input.reference?.trim() || null,
    created_at: at,
  };
  const item = makeOutboxItem('record_tab_payment', payload, at, profile?.userId ?? null);

  await db.transaction('rw', db.outbox, async () => {
    await db.outbox.put(item);
  });

  dispatchOutboxChanged();
}

// ---------- retry / dismiss ----------------------------------------------
export async function retryOutboxItem(id: string): Promise<void> {
  await db.transaction('rw', db.outbox, db.localSales, async () => {
    const item = await db.outbox.get(id);
    if (!item) return;
    await db.outbox.update(id, {
      status: 'pending',
      attempts: 0,
      nextAttemptAt: nowIso(),
      lastError: null,
    });
    if (item.type === 'create_sale') {
      const parsed = createSalePayloadSchema.safeParse(item.payload);
      if (parsed.success) {
        const sale = await db.localSales.get(parsed.data.id);
        if (sale) {
          await db.localSales.update(sale.id, { failed: false, syncError: null });
        }
      }
    }
  });
  dispatchOutboxChanged();
}

export async function dismissOutboxItem(id: string): Promise<void> {
  await db.outbox.delete(id);
  dispatchOutboxChanged();
}

// ---------- export unsynced ----------------------------------------------
/** Pure helper: pretty-printed JSON for the unsynced-sales export file. */
export function buildUnsyncedSalesJson(sales: readonly LocalSale[], deviceId: string): string {
  return JSON.stringify({ exportedAt: nowIso(), deviceId, sales }, null, 2);
}

/** Triggers a browser download of un-synced localSales (JSON). Returns how many were exported. */
export async function exportUnsyncedSales(): Promise<number> {
  const all = await db.localSales.toArray();
  const unsynced = all.filter((sale) => !sale.synced);
  const deviceId = await getDeviceId();
  const json = buildUnsyncedSalesJson(unsynced, deviceId);

  if (
    typeof document !== 'undefined' &&
    typeof Blob !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const link = document.createElement('a');
    link.href = url;
    link.download = `front-page-club-unsynced-${timestamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }
  return unsynced.length;
}
