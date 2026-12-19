/**
 * Pure helpers for the sales history page (T8): sync badges, totals, filtering
 * and merging of local + server sales into list items.
 * No React, no network — safe to unit test. All money in integer cents.
 */
import { toCents } from '@/lib/money';
import { paymentDifferenceCents } from '@/lib/paymentMismatch';
import { todayNairobi, toNairobiDateString } from '@/lib/time';
import type { BadgeProps } from '@/components';
import type { LocalSale } from '@/types/domain';
import type { PaymentMethod, SaleStatus } from '@/types/db';

export type SyncBadge = 'Synced' | 'Waiting' | 'Failed';

/** A server sale row with embedded cashier + payments (as fetched by T8). */
export interface ServerSale {
  id: string;
  receipt_no: number;
  local_ref: string | null;
  status: SaleStatus;
  total: number;
  subtotal: number;
  discount: number;
  payment_difference?: number | string | null;
  sold_at: string;
  cashier_id: string;
  cashier: { full_name: string } | null;
  payments: Array<{ method: PaymentMethod; status: string; amount: number }>;
  void_reason: string | null;
  voided_at: string | null;
}

export interface SaleListItem {
  id: string;
  source: 'local' | 'server';
  receiptNo: number | null;
  localRef: string | null;
  status: SaleStatus;
  soldAt: string;
  totalCents: number;
  discountCents: number;
  /** Money collected minus server total, in cents (0 = no mismatch). Manager/owner only. */
  paymentDifferenceCents: number;
  cashierId: string | null;
  cashierName: string | null;
  paymentMethods: PaymentMethod[];
  voidReason: string | null;
  synced: boolean;
  failed: boolean;
  badge: SyncBadge;
}

/** Sync badge for a locally stored sale. */
export function syncBadgeForLocalSale(sale: LocalSale): SyncBadge {
  if (sale.failed) return 'Failed';
  if (sale.synced) return 'Synced';
  return 'Waiting';
}

export function syncBadgeColor(badge: SyncBadge): BadgeProps['color'] {
  if (badge === 'Synced') return 'green';
  if (badge === 'Failed') return 'red';
  return 'amber';
}

export function localSaleToListItem(sale: LocalSale): SaleListItem {
  return {
    id: sale.id,
    source: 'local',
    receiptNo: sale.serverReceiptNo,
    localRef: sale.localRef,
    status: 'completed',
    soldAt: sale.soldAt,
    totalCents: sale.serverTotalCents ?? sale.localTotalCents,
    discountCents: sale.discountCents,
    paymentDifferenceCents: 0,
    cashierId: sale.cashierId,
    cashierName: sale.cashierName,
    paymentMethods: sale.payments.map((p) => p.method),
    voidReason: null,
    synced: sale.synced,
    failed: sale.failed,
    badge: syncBadgeForLocalSale(sale),
  };
}

export function serverSaleToListItem(sale: ServerSale): SaleListItem {
  return {
    id: sale.id,
    source: 'server',
    receiptNo: sale.receipt_no,
    localRef: sale.local_ref,
    status: sale.status,
    soldAt: sale.sold_at,
    totalCents: toCents(sale.total),
    discountCents: toCents(sale.discount),
    paymentDifferenceCents: paymentDifferenceCents(sale.payment_difference),
    cashierId: sale.cashier_id,
    cashierName: sale.cashier?.full_name ?? null,
    paymentMethods: sale.payments.map((p) => p.method),
    voidReason: sale.void_reason,
    synced: true,
    failed: false,
    badge: 'Synced',
  };
}

/** Merge local sales (preferred) with server-only sales, newest first. */
export function mergeCashierSales(local: LocalSale[], server: ServerSale[]): SaleListItem[] {
  const localIds = new Set(local.map((s) => s.id));
  const items: SaleListItem[] = local.map(localSaleToListItem);
  for (const s of server) {
    if (!localIds.has(s.id)) items.push(serverSaleToListItem(s));
  }
  items.sort((a, b) => (b.soldAt > a.soldAt ? 1 : b.soldAt < a.soldAt ? -1 : 0));
  return items;
}

/** Local sales that happened on the current Nairobi day. */
export function todaysLocalSales(sales: LocalSale[]): LocalSale[] {
  const today = todayNairobi();
  return sales.filter((s) => toNairobiDateString(s.soldAt) === today);
}

export interface SaleTotals {
  revenueCents: number;
  saleCount: number;
  discountCents: number;
  voidedCount: number;
  voidedValueCents: number;
}

/** Totals over the (already filtered) displayed sales. Integer cents only. */
export function computeSaleTotals(sales: readonly SaleListItem[]): SaleTotals {
  let revenueCents = 0;
  let saleCount = 0;
  let discountCents = 0;
  let voidedCount = 0;
  let voidedValueCents = 0;
  for (const s of sales) {
    if (s.status === 'voided') {
      voidedCount += 1;
      voidedValueCents += s.totalCents;
    } else {
      revenueCents += s.totalCents;
      saleCount += 1;
      discountCents += s.discountCents;
    }
  }
  return { revenueCents, saleCount, discountCents, voidedCount, voidedValueCents };
}
