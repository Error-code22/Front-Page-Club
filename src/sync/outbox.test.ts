import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { db } from '@/db/dexie';
import { META } from '@/db/meta';
import { AppError } from '@/lib/errors';
import {
  enqueueCreateSale,
  enqueueOpenShift,
  enqueueCloseShift,
  enqueueAddCustomer,
  enqueueRecordTabPayment,
  retryOutboxItem,
  dismissOutboxItem,
  exportUnsyncedSales,
  buildUnsyncedSalesJson,
  OUTBOX_CHANGED_EVENT,
} from './outbox';
import type { CreateSaleInput, OutboxItem } from '@/types/domain';
import type { CreateSalePayload } from '@/types/db';

function asSalePayload(item: OutboxItem): CreateSalePayload {
  return item.payload as unknown as CreateSalePayload;
}

function clearTables(): Promise<void> {
  return db.transaction('rw', db.outbox, db.localSales, db.meta, db.customers, async () => {
    await db.outbox.clear();
    await db.localSales.clear();
    await db.meta.clear();
    await db.customers.clear();
  });
}

const baseInput = (overrides: Partial<CreateSaleInput> = {}): CreateSaleInput => ({
  lines: [
    {
      productId: 'prod-tusker',
      name: 'Tusker Lager 500ml',
      unitPriceCents: 30000,
      quantity: 2,
      unit: 'piece',
      trackStock: true,
    },
    {
      productId: 'prod-water',
      name: 'Water 500ml',
      unitPriceCents: 5000,
      quantity: 1,
      unit: 'bottle',
      trackStock: false,
    },
  ],
  discountCents: 0,
  payments: [{ method: 'cash', amountCents: 65000 }],
  customerId: null,
  customerName: null,
  shiftId: null,
  notes: null,
  cashierRole: 'cashier',
  ...overrides,
});

let capturedEvents: string[] = [];
beforeEach(async () => {
  await clearTables();
  capturedEvents = [];
  if (typeof window !== 'undefined') {
    window.addEventListener(OUTBOX_CHANGED_EVENT, () => {
      capturedEvents.push(OUTBOX_CHANGED_EVENT);
    });
  }
});
afterEach(async () => {
  if (typeof window !== 'undefined') {
    window.removeEventListener(OUTBOX_CHANGED_EVENT, () => {
      capturedEvents.push(OUTBOX_CHANGED_EVENT);
    });
  }
  await clearTables();
});

describe('enqueueCreateSale', () => {
  it('writes localSale + outbox item, assigns local ref, increments counter', async () => {
    const { sale, outboxItem } = await enqueueCreateSale(baseInput());

    expect(sale.localRef).toMatch(/-000001$/);
    expect(sale.synced).toBe(false);
    expect(sale.failed).toBe(false);
    expect(sale.serverReceiptNo).toBeNull();
    expect(sale.changeCents).toBe(0);
    expect(sale.localTotalCents).toBe(65000);
    expect(sale.localSubtotalCents).toBe(65000);
    expect(sale.cashierId).toBeNull();
    expect(sale.soldAt).toBeDefined();

    expect(outboxItem.type).toBe('create_sale');
    expect(outboxItem.status).toBe('pending');
    expect(outboxItem.attempts).toBe(0);
    expect(asSalePayload(outboxItem).id).toBe(sale.id);
    expect(asSalePayload(outboxItem).device_id).toBeDefined();
    expect(asSalePayload(outboxItem).sold_at).toBe(sale.soldAt);

    const stored = await db.localSales.get(sale.id);
    expect(stored?.synced).toBe(false);
    const counter = await db.meta.get(META.saleCounter);
    expect(counter?.value).toBe(1);
    expect(capturedEvents).toContain(OUTBOX_CHANGED_EVENT);
  });

  it('increments the local ref counter on the next sale', async () => {
    const first = await enqueueCreateSale(baseInput());
    const second = await enqueueCreateSale(baseInput());
    expect(second.sale.localRef).toMatch(/-000002$/);
    expect(second.sale.localRef).not.toBe(first.sale.localRef);
    expect((await db.meta.get(META.saleCounter))?.value).toBe(2);
  });

  it('strips discount for cashiers', async () => {
    const { sale, outboxItem } = await enqueueCreateSale(
      baseInput({
        cashierRole: 'cashier',
        discountCents: 5000,
        notes: 'happy hour',
      }),
    );
    expect(sale.discountCents).toBe(0);
    expect(sale.localTotalCents).toBe(65000);
    expect(asSalePayload(outboxItem).discount).toBe(0);
    expect(asSalePayload(outboxItem).notes).toBe('happy hour');
  });

  it('honours discount with a note for managers', async () => {
    const { sale, outboxItem } = await enqueueCreateSale(
      baseInput({
        cashierRole: 'manager',
        discountCents: 5000,
        payments: [{ method: 'cash', amountCents: 60000 }],
        notes: 'promo',
      }),
    );
    expect(sale.discountCents).toBe(5000);
    expect(sale.localTotalCents).toBe(60000);
    expect(asSalePayload(outboxItem).discount).toBe(50);
    expect(asSalePayload(outboxItem).notes).toBe('promo');
  });

  it('requires a discount note for manager discounts', async () => {
    await expect(
      enqueueCreateSale(
        baseInput({
          cashierRole: 'manager',
          discountCents: 5000,
        }),
      ),
    ).rejects.toMatchObject(
      new AppError('A note (at least 3 characters) is required for a discount.', 'VALIDATION'),
    );
  });

  it('throws when payments do not add up to the total', async () => {
    await expect(
      enqueueCreateSale(
        baseInput({
          payments: [{ method: 'cash', amountCents: 50000 }],
        }),
      ),
    ).rejects.toMatchObject(
      new AppError('Payments do not add up to the sale total.', 'VALIDATION'),
    );
  });

  it('rejects an empty cart', async () => {
    await expect(enqueueCreateSale(baseInput({ lines: [] }))).rejects.toMatchObject(
      new AppError('Add at least one item to the sale.', 'VALIDATION'),
    );
  });

  it('rejects quantities outside 1..999', async () => {
    await expect(
      enqueueCreateSale(
        baseInput({
          lines: [
            {
              productId: 'p1',
              name: 'x',
              unitPriceCents: 1000,
              quantity: 0,
              unit: 'piece',
              trackStock: true,
            },
          ],
        }),
      ),
    ).rejects.toThrow(AppError);
    await expect(
      enqueueCreateSale(
        baseInput({
          lines: [
            {
              productId: 'p1',
              name: 'x',
              unitPriceCents: 1000,
              quantity: 1000,
              unit: 'piece',
              trackStock: true,
            },
          ],
        }),
      ),
    ).rejects.toThrow(AppError);
  });

  it('rejects cash tendered below the amount', async () => {
    await expect(
      enqueueCreateSale(
        baseInput({
          payments: [{ method: 'cash', amountCents: 65000, tenderedCents: 50000 }],
        }),
      ),
    ).rejects.toThrow(AppError);
  });

  it('requires a customer for tab payments', async () => {
    await expect(
      enqueueCreateSale(
        baseInput({
          payments: [{ method: 'tab', amountCents: 65000 }],
        }),
      ),
    ).rejects.toThrow(AppError);
  });

  it('computes cash change due', async () => {
    const { sale } = await enqueueCreateSale(
      baseInput({
        lines: [
          {
            productId: 'p1',
            name: 'x',
            unitPriceCents: 30000,
            quantity: 1,
            unit: 'piece',
            trackStock: true,
          },
        ],
        payments: [{ method: 'cash', amountCents: 30000, tenderedCents: 50000 }],
      }),
    );
    expect(sale.changeCents).toBe(20000);
  });

  it('sends no prices in the payload', async () => {
    const { outboxItem } = await enqueueCreateSale(baseInput());
    const payload = asSalePayload(outboxItem);
    for (const item of payload.items) {
      expect(Object.keys(item).sort()).toEqual(['product_id', 'quantity']);
    }
    for (const pay of payload.payments) {
      const keys = Object.keys(pay);
      expect(keys).toContain('method');
      expect(keys).toContain('amount');
      expect(keys).not.toContain('unit_price');
      expect(keys).not.toContain('price');
    }
  });

  it('uses the provided shift id', async () => {
    const shiftId = 'shift-123';
    const { outboxItem } = await enqueueCreateSale(baseInput({ shiftId }));
    expect(asSalePayload(outboxItem).shift_id).toBe(shiftId);
  });

  it('falls back to the locally tracked open shift', async () => {
    await db.meta.put({
      key: META.openShift,
      value: { id: 'shift-local', openedAt: new Date().toISOString(), openingFloatCents: 10000 },
    });
    const { outboxItem } = await enqueueCreateSale(baseInput());
    expect(asSalePayload(outboxItem).shift_id).toBe('shift-local');
  });

  it('uses the device id and sells with no shift when none is open', async () => {
    const { outboxItem } = await enqueueCreateSale(baseInput());
    expect(asSalePayload(outboxItem).device_id).toMatch(/^TAB-[A-Z0-9]{4}$/);
    expect(asSalePayload(outboxItem).shift_id).toBeNull();
  });
});

describe('retryOutboxItem / dismissOutboxItem', () => {
  it('resets a failed create_sale item and clears the sale failure flag', async () => {
    const { sale, outboxItem } = await enqueueCreateSale(baseInput());
    await db.outbox.update(outboxItem.id, { status: 'failed', attempts: 7, lastError: 'boom' });
    await db.localSales.update(sale.id, { failed: true, syncError: 'boom' });

    await retryOutboxItem(outboxItem.id);

    const item = await db.outbox.get(outboxItem.id);
    expect(item?.status).toBe('pending');
    expect(item?.attempts).toBe(0);
    expect(item?.lastError).toBeNull();
    const updated = await db.localSales.get(sale.id);
    expect(updated?.failed).toBe(false);
    expect(updated?.syncError).toBeNull();
  });

  it('deletes a dismissed item', async () => {
    const { outboxItem } = await enqueueCreateSale(baseInput());
    await dismissOutboxItem(outboxItem.id);
    expect(await db.outbox.get(outboxItem.id)).toBeUndefined();
  });
});

describe('open_shift / close_shift / add_customer / record_tab_payment', () => {
  it('enqueues open_shift and stores the local meta', async () => {
    const id = await enqueueOpenShift(10000);
    const meta = await db.meta.get(META.openShift);
    expect(meta?.value).toMatchObject({
      id,
      openedAt: expect.any(String),
      openingFloatCents: 10000,
    });
    const item = (await db.outbox.toArray())[0];
    expect(item?.type).toBe('open_shift');
    expect(item?.payload).toMatchObject({
      id,
      opening_float_cents: 10000,
      opened_at: expect.any(String),
    });
  });

  it('rejects a negative opening float', async () => {
    await expect(enqueueOpenShift(-100)).rejects.toThrow(AppError);
  });

  it('enqueues close_shift and clears the local open shift', async () => {
    await db.meta.put({
      key: META.openShift,
      value: { id: 'shift-1', openedAt: new Date().toISOString(), openingFloatCents: 0 },
    });
    await enqueueCloseShift('shift-1', 40000, 'notes');
    expect(await db.meta.get(META.openShift)).toBeUndefined();
    const item = (await db.outbox.toArray())[0];
    expect(item?.type).toBe('close_shift');
    expect(item?.payload).toMatchObject({
      shift_id: 'shift-1',
      counted_cash_cents: 40000,
      notes: 'notes',
    });
  });

  it('creates a customer locally and queues add_customer', async () => {
    const row = await enqueueAddCustomer('Jane Doe', '0700000000');
    expect(row.name).toBe('Jane Doe');
    expect(row.phone).toBe('0700000000');
    expect(row.is_active).toBe(true);
    expect(await db.customers.get(row.id)).toBeDefined();
    const item = (await db.outbox.toArray())[0];
    expect(item?.type).toBe('add_customer');
    expect(item?.payload).toMatchObject({ id: row.id, name: 'Jane Doe', phone: '0700000000' });
  });

  it('requires a non-empty customer name', async () => {
    await expect(enqueueAddCustomer('   ', '0700')).rejects.toThrow(AppError);
  });

  it('enqueues record_tab_payment without a customer row', async () => {
    await enqueueRecordTabPayment({
      customerId: 'cust-1',
      amountCents: 5000,
      method: 'cash',
      reference: 'ref',
    });
    const item = (await db.outbox.toArray())[0];
    expect(item?.type).toBe('record_tab_payment');
    expect(item?.payload).toMatchObject({
      customer_id: 'cust-1',
      amount_cents: 5000,
      method: 'cash',
      reference: 'ref',
    });
  });

  it('gives every tab payment its own id (idempotency key) so a retry cannot double-settle', async () => {
    await enqueueRecordTabPayment({ customerId: 'cust-1', amountCents: 5000, method: 'cash' });
    await enqueueRecordTabPayment({ customerId: 'cust-1', amountCents: 5000, method: 'cash' });
    const [a, b] = await db.outbox.toArray();
    const idA = (a?.payload as { id?: string }).id;
    const idB = (b?.payload as { id?: string }).id;
    expect(idA).toBeTruthy();
    expect(idB).toBeTruthy();
    expect(idA).not.toBe(idB);
  });

  it('rejects tab as a settlement method', async () => {
    await expect(
      // @ts-expect-error — 'tab' is intentionally not allowed for tab settlements
      enqueueRecordTabPayment({ customerId: 'cust-1', amountCents: 5000, method: 'tab' }),
    ).rejects.toThrow(AppError);
  });
});

describe('unsynced sales export', () => {
  it('buildUnsyncedSalesJson shape', async () => {
    const { sale } = await enqueueCreateSale(baseInput());
    const json = buildUnsyncedSalesJson([sale], 'TAB-TEST');
    const parsed = JSON.parse(json);
    expect(parsed.deviceId).toBe('TAB-TEST');
    expect(parsed.exportedAt).toBeDefined();
    expect(parsed.sales).toHaveLength(1);
    expect(parsed.sales[0].id).toBe(sale.id);
  });

  it('exportUnsyncedSales returns the unsynced count', async () => {
    await enqueueCreateSale(baseInput());
    const { sale: syncedSale } = await enqueueCreateSale(baseInput());
    await db.localSales.update(syncedSale.id, { synced: true });

    const count = await exportUnsyncedSales();
    expect(count).toBe(1);
  });
});
