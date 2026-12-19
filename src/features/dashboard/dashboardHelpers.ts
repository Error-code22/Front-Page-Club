/**
 * Pure calculations for the dashboard. All money in integer cents.
 * No network, no UI — safe to unit test.
 */
import { sumCents, toCents } from '@/lib/money';
import type { DailySalesRow, ProductPerformanceRow, SalesByMethodRow } from '@/types/db';

export interface DailySummary {
  revenueCents: number;
  salesCount: number;
  avgCents: number;
  voidsCount: number;
  voidsValueCents: number;
  discountsCents: number;
}

export interface MethodSplit {
  cash: number;
  mpesa: number;
  card: number;
  tab: number;
}

export interface StaffPerf {
  cashierId: string;
  cashierName: string;
  salesCount: number;
  revenueCents: number;
}

export interface VoidByUser {
  userId: string;
  userName: string;
  count: number;
  valueCents: number;
}

/** Rows needed from `sales` for staff / voids aggregation (supabase returns them embedded). */
export interface SaleAggregateRow {
  id: string;
  total: number | string;
  payment_difference?: number | string | null;
  status: 'completed' | 'voided';
  sold_at: string;
  cashier_id: string;
  voided_by: string | null;
  cashier: { full_name: string | null } | null;
  voided: { full_name: string | null } | null;
}

export function computeDailySummary(daily: readonly DailySalesRow[]): DailySummary {
  let revenueCents = 0;
  let salesCount = 0;
  let voidsCount = 0;
  let voidsValueCents = 0;
  let discountsCents = 0;
  for (const d of daily) {
    salesCount += d.sales_count;
    revenueCents += toCents(d.revenue);
    discountsCents += toCents(d.discounts);
    voidsCount += d.voided_count;
    voidsValueCents += toCents(d.voided_total);
  }
  return {
    revenueCents,
    salesCount,
    avgCents: salesCount > 0 ? Math.round(revenueCents / salesCount) : 0,
    voidsCount,
    voidsValueCents,
    discountsCents,
  };
}

export function computeMethodSplit(methods: readonly SalesByMethodRow[]): MethodSplit {
  const split: MethodSplit = { cash: 0, mpesa: 0, card: 0, tab: 0 };
  for (const m of methods) {
    const cents = toCents(m.amount);
    if (m.method === 'cash') split.cash += cents;
    else if (m.method === 'mpesa') split.mpesa += cents;
    else if (m.method === 'card') split.card += cents;
    else if (m.method === 'tab') split.tab += cents;
  }
  return split;
}

export function computeProfitCents(products: readonly ProductPerformanceRow[]): number {
  return sumCents(products.map((p) => toCents(p.profit)));
}

function aggregateByProduct(products: readonly ProductPerformanceRow[]): ProductPerformanceRow[] {
  const byId = new Map<string, ProductPerformanceRow>();
  for (const p of products) {
    const existing = byId.get(p.product_id);
    if (existing) {
      existing.units_sold += p.units_sold;
      existing.revenue += p.revenue;
      existing.profit += p.profit;
    } else {
      byId.set(p.product_id, { ...p });
    }
  }
  return [...byId.values()];
}

export function topProductsByUnits(
  products: readonly ProductPerformanceRow[],
  limit = 10,
): ProductPerformanceRow[] {
  return aggregateByProduct(products)
    .sort(
      (a, b) =>
        b.units_sold - a.units_sold ||
        b.revenue - a.revenue ||
        b.product_name.localeCompare(a.product_name),
    )
    .slice(0, limit);
}

export function topProductsByRevenue(
  products: readonly ProductPerformanceRow[],
  limit = 10,
): ProductPerformanceRow[] {
  return aggregateByProduct(products)
    .sort(
      (a, b) =>
        b.revenue - a.revenue ||
        b.units_sold - a.units_sold ||
        b.product_name.localeCompare(a.product_name),
    )
    .slice(0, limit);
}

export function computeStaffPerformance(rows: readonly SaleAggregateRow[]): StaffPerf[] {
  const byId = new Map<string, { name: string; salesCount: number; revenueCents: number }>();
  for (const r of rows) {
    if (r.status !== 'completed') continue;
    const current = byId.get(r.cashier_id);
    const name = r.cashier?.full_name ?? 'Cashier';
    const cents = toCents(r.total);
    if (current) {
      current.salesCount += 1;
      current.revenueCents += cents;
    } else {
      byId.set(r.cashier_id, { name, salesCount: 1, revenueCents: cents });
    }
  }
  return [...byId.entries()]
    .map(([cashierId, { name, salesCount, revenueCents }]) => ({
      cashierId,
      cashierName: name,
      salesCount,
      revenueCents,
    }))
    .sort(
      (a, b) =>
        b.revenueCents - a.revenueCents ||
        b.salesCount - a.salesCount ||
        a.cashierName.localeCompare(b.cashierName),
    );
}

export function computeVoidsByUser(rows: readonly SaleAggregateRow[]): VoidByUser[] {
  const byId = new Map<string, { name: string; count: number; valueCents: number }>();
  for (const r of rows) {
    if (r.status !== 'voided') continue;
    const userId = r.voided_by ?? 'unknown';
    const current = byId.get(userId);
    const name = r.voided?.full_name ?? (userId === 'unknown' ? 'Unknown user' : 'Cashier');
    const cents = toCents(r.total);
    if (current) {
      current.count += 1;
      current.valueCents += cents;
    } else {
      byId.set(userId, { name, count: 1, valueCents: cents });
    }
  }
  return [...byId.entries()]
    .map(([userId, { name, count, valueCents }]) => ({ userId, userName: name, count, valueCents }))
    .sort(
      (a, b) =>
        b.valueCents - a.valueCents || b.count - a.count || a.userName.localeCompare(b.userName),
    );
}
