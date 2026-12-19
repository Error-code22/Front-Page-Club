import { describe, expect, it } from 'vitest';
import {
  syncBadgeForLocalSale,
  syncBadgeColor,
  localSaleToListItem,
  serverSaleToListItem,
  mergeCashierSales,
  todaysLocalSales,
  computeSaleTotals,
  type ServerSale,
  type SaleListItem,
} from './salesHelpers';
import type { LocalSale } from '@/types/domain';
import type { CreateSalePayload } from '@/types/db';
import { todayNairobi, addDaysNairobi } from '@/lib/time';

const payload = (): CreateSalePayload => ({
  id: 'sale-payload',
  device_id: 'TAB',
  local_ref: 'TAB-0001',
  sold_at: '2026-12-18T20:15:00+03:00',
  customer_id: null,
  shift_id: null,
  notes: null,
  discount: 0,
  items: [{ product_id: 'p1', quantity: 1 }],
  payments: [{ method: 'cash', amount: 1000 }],
});

const localSale = (overrides: Partial<LocalSale> = {}): LocalSale => ({
  id: 'local-1',
  localRef: 'TAB-0001',
  deviceId: 'TAB',
  payload: payload(),
  lines: [
    {
      productId: 'p1',
      name: 'Tusker',
      quantity: 2,
      unitPriceCents: 30000,
      unit: 'piece',
      trackStock: true,
    },
  ],
  payments: [{ method: 'cash', amountCents: 65000, tenderedCents: 100000 }],
  localSubtotalCents: 65000,
  discountCents: 0,
  localTotalCents: 65000,
  changeCents: 35000,
  serverReceiptNo: null,
  serverTotalCents: null,
  synced: false,
  failed: false,
  syncError: null,
  createdAt: '2026-12-18T20:15:00+03:00',
  soldAt: '2026-12-18T20:15:00+03:00',
  cashierId: 'cashier-1',
  cashierName: 'Mary',
  customerId: null,
  customerName: null,
  notes: null,
  ...overrides,
});

const serverSale = (overrides: Partial<ServerSale> = {}): ServerSale => ({
  id: 'server-1',
  receipt_no: 7,
  local_ref: null,
  status: 'completed',
  total: 650,
  subtotal: 650,
  discount: 0,
  sold_at: '2026-12-18T20:15:00+03:00',
  cashier_id: 'cashier-1',
  cashier: { full_name: 'Mary' },
  payments: [{ method: 'cash', status: 'confirmed', amount: 650 }],
  void_reason: null,
  voided_at: null,
  ...overrides,
});

describe('syncBadgeForLocalSale', () => {
  it('failed => Failed', () => {
    expect(syncBadgeForLocalSale(localSale({ failed: true, synced: false }))).toBe('Failed');
  });
  it('synced => Synced', () => {
    expect(syncBadgeForLocalSale(localSale({ failed: false, synced: true }))).toBe('Synced');
  });
  it('neither => Waiting', () => {
    expect(syncBadgeForLocalSale(localSale({ failed: false, synced: false }))).toBe('Waiting');
  });
});

describe('syncBadgeColor', () => {
  it('maps badges to colors', () => {
    expect(syncBadgeColor('Synced')).toBe('green');
    expect(syncBadgeColor('Failed')).toBe('red');
    expect(syncBadgeColor('Waiting')).toBe('amber');
  });
});

describe('localSaleToListItem', () => {
  it('uses server total when synced', () => {
    const item = localSaleToListItem(
      localSale({ synced: true, serverTotalCents: 9999, localTotalCents: 100 }),
    );
    expect(item.totalCents).toBe(9999);
    expect(item.badge).toBe('Synced');
  });
  it('falls back to local total when not synced', () => {
    const item = localSaleToListItem(
      localSale({ synced: false, serverTotalCents: null, localTotalCents: 5000 }),
    );
    expect(item.totalCents).toBe(5000);
    expect(item.badge).toBe('Waiting');
  });
  it('marks failed sales', () => {
    const item = localSaleToListItem(localSale({ failed: true }));
    expect(item.failed).toBe(true);
    expect(item.badge).toBe('Failed');
  });
});

describe('serverSaleToListItem', () => {
  it('converts server sale to list item in cents', () => {
    const item = serverSaleToListItem(serverSale({ total: 650.5, discount: 50 }));
    expect(item.totalCents).toBe(65050);
    expect(item.discountCents).toBe(5000);
    expect(item.receiptNo).toBe(7);
    expect(item.cashierName).toBe('Mary');
    expect(item.source).toBe('server');
    expect(item.badge).toBe('Synced');
    expect(item.paymentDifferenceCents).toBe(0);
  });

  it('carries a non-zero payment_difference in cents', () => {
    const item = serverSaleToListItem(serverSale({ payment_difference: '-12.50' }));
    expect(item.paymentDifferenceCents).toBe(-1250);
  });
});

describe('mergeCashierSales', () => {
  it('dedups by id, local preferred, newest first', () => {
    const local = localSale({ soldAt: '2026-12-18T20:15:00+03:00' });
    const server = serverSale({ id: local.id, sold_at: '2026-12-18T21:00:00+03:00' }); // same id, newer
    const other = serverSale({ id: 'server-2', sold_at: '2026-12-18T19:00:00+03:00' });
    const items = mergeCashierSales([local], [server, other]);
    expect(items.map((i) => i.id)).toEqual([local.id, 'server-2']);
    expect(items.find((i) => i.id === local.id)?.source).toBe('local');
  });
});

describe('todaysLocalSales', () => {
  const today = todayNairobi();
  const yesterday = addDaysNairobi(today, -1);
  it('filters to current Nairobi day', () => {
    const sales = [
      localSale({ id: 'a', soldAt: `${today}T10:00:00+03:00` }),
      localSale({ id: 'b', soldAt: `${yesterday}T10:00:00+03:00` }),
    ];
    expect(todaysLocalSales(sales).map((s) => s.id)).toEqual(['a']);
  });
});

describe('computeSaleTotals', () => {
  const completed = (totalCents: number, discountCents = 0): SaleListItem =>
    serverSaleToListItem(
      serverSale({ id: 'c-' + totalCents, total: totalCents / 100, discount: discountCents / 100 }),
    ) as unknown as SaleListItem;
  const voided = (totalCents: number): SaleListItem =>
    serverSaleToListItem(
      serverSale({ id: 'v-' + totalCents, status: 'voided', total: totalCents / 100 }),
    ) as unknown as SaleListItem;

  it('sums completed revenue, count, discounts, and voided separately', () => {
    const totals = computeSaleTotals([completed(10000, 1000), completed(20000), voided(5000)]);
    expect(totals.revenueCents).toBe(30000);
    expect(totals.saleCount).toBe(2);
    expect(totals.discountCents).toBe(1000);
    expect(totals.voidedCount).toBe(1);
    expect(totals.voidedValueCents).toBe(5000);
  });

  it('excludes voided sales from revenue and count', () => {
    const totals = computeSaleTotals([voided(9999)]);
    expect(totals.revenueCents).toBe(0);
    expect(totals.saleCount).toBe(0);
    expect(totals.voidedCount).toBe(1);
  });
});
