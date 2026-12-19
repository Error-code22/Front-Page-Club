import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { db } from '@/db/dexie';
import { AppError } from '@/lib/errors';
import { classifyError, backoffDelayMs, processOutboxOnce } from './engine';

vi.mock('@/lib/supabase', () => {
  const rpc = vi.fn();
  const from = vi.fn((_table: string) => ({
    insert: vi.fn().mockResolvedValue({ error: null }),
    select: vi.fn().mockResolvedValue({ data: [], error: null }),
  }));
  return {
    supabase: {
      rpc,
      from,
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }) },
    },
  };
});

import { supabase } from '@/lib/supabase';

const rpcMock = vi.mocked(supabase.rpc);
const getSessionMock = vi.mocked(supabase.auth.getSession);

const validSaleResult = {
  data: { id: 'sale-1', receipt_no: 1, total: '650.00', status: 'completed', duplicate: false },
  error: null,
  success: true,
  count: 0,
  status: 200,
  statusText: 'OK',
} as const;

async function seedLocalSale(id: string): Promise<void> {
  await db.localSales.put({
    id,
    localRef: 'D-1',
    deviceId: 'D',
    payload: {
      id,
      device_id: 'D',
      local_ref: 'D-1',
      sold_at: pastIso(5),
      customer_id: null,
      shift_id: null,
      notes: null,
      discount: 0,
      items: [{ product_id: 'p1', quantity: 1 }],
      payments: [{ method: 'cash', amount: 650 }],
    },
    lines: [],
    payments: [],
    localSubtotalCents: 65000,
    discountCents: 0,
    localTotalCents: 65000,
    changeCents: 0,
    serverReceiptNo: null,
    serverTotalCents: null,
    synced: false,
    failed: false,
    syncError: null,
    createdAt: pastIso(5),
    soldAt: pastIso(5),
    cashierId: null,
    cashierName: null,
    customerId: null,
    customerName: null,
    notes: null,
  });
}

function pastIso(minutesAgo: number): string {
  return new Date(Date.now() - minutesAgo * 60 * 1000).toISOString();
}

async function clearOutboxTables(): Promise<void> {
  await db.transaction('rw', db.outbox, db.localSales, db.meta, async () => {
    await db.outbox.clear();
    await db.localSales.clear();
    await db.meta.clear();
  });
}

beforeEach(async () => {
  await clearOutboxTables();
  vi.clearAllMocks();
  getSessionMock.mockResolvedValue({ data: { session: null }, error: null });
  rpcMock.mockResolvedValue(validSaleResult);
});

afterEach(async () => {
  await clearOutboxTables();
});

describe('classifyError', () => {
  it('treats network / timeout / 5xx / 401 as retryable', () => {
    expect(classifyError(new TypeError('Failed to fetch')).kind).toBe('retryable');
    expect(classifyError(new AppError('The request timed out.', 'TIMEOUT')).kind).toBe('retryable');
    expect(classifyError({ status: 503, message: 'unavailable' }).kind).toBe('retryable');
    expect(classifyError({ status: 500, message: 'boom' }).kind).toBe('retryable');
    expect(classifyError({ status: 408, message: 'timeout' }).kind).toBe('retryable');
    expect(classifyError({ code: 'PGRST301', message: 'jwt expired' }).kind).toBe('retryable');
    expect(classifyError({ code: '401', message: 'invalid jwt' }).kind).toBe('retryable');
  });

  it('treats business and validation errors as permanent', () => {
    expect(
      classifyError({ code: 'P0001', message: 'payments (100) must equal the sale total (200)' })
        .kind,
    ).toBe('permanent');
    expect(classifyError({ status: 400, message: 'unknown product xyz' }).kind).toBe('permanent');
    expect(classifyError({ status: 403, message: 'not authorised' }).kind).toBe('permanent');
    expect(classifyError({ code: '23505', message: 'duplicate key' }).kind).toBe('permanent');
    expect(classifyError(new Error('something else')).kind).toBe('permanent');
  });
});

describe('backoffDelayMs', () => {
  it('starts at 2 s with ±25 % jitter', () => {
    expect(backoffDelayMs(1, () => 0.5)).toBe(2000);
    expect(backoffDelayMs(1, () => 0)).toBe(1500);
    expect(backoffDelayMs(1, () => 1)).toBe(2500);
  });

  it('grows exponentially and caps at 5 minutes', () => {
    expect(backoffDelayMs(2, () => 0.5)).toBe(4000);
    expect(backoffDelayMs(3, () => 0.5)).toBe(8000);
    expect(backoffDelayMs(30, () => 1)).toBe(300000);
    expect(backoffDelayMs(100, () => 1)).toBe(300000);
    expect(backoffDelayMs(0, () => 0.5)).toBe(2000);
  });
});

async function insertItem(overrides: {
  createdAt?: string;
  nextAttemptAt?: string;
  attempts?: number;
  payload?: unknown;
}): Promise<string> {
  const id = 'item-' + Math.random().toString(36).slice(2);
  await db.outbox.put({
    id,
    type: 'create_sale',
    payload: overrides.payload ?? {
      id: 'sale-x',
      device_id: 'TAB-TEST',
      local_ref: 'TAB-TEST-000001',
      sold_at: pastIso(5),
      customer_id: null,
      shift_id: null,
      notes: null,
      discount: 0,
      items: [{ product_id: 'p1', quantity: 1 }],
      payments: [{ method: 'cash', amount: 650 }],
    },
    status: 'pending',
    attempts: overrides.attempts ?? 0,
    lastError: null,
    createdAt: overrides.createdAt ?? pastIso(5),
    nextAttemptAt: overrides.nextAttemptAt ?? pastIso(5),
    actorId: null,
  });
  return id;
}

describe('processOutboxOnce', () => {
  it('processes pending items FIFO and removes them on success', async () => {
    rpcMock.mockResolvedValue(validSaleResult);

    await seedLocalSale('sale-a');
    await seedLocalSale('sale-b');
    await insertItem({
      payload: {
        id: 'sale-a',
        device_id: 'D',
        local_ref: 'D-1',
        sold_at: pastIso(10),
        customer_id: null,
        shift_id: null,
        notes: null,
        discount: 0,
        items: [{ product_id: 'p1', quantity: 1 }],
        payments: [{ method: 'cash', amount: 650 }],
      },
      createdAt: pastIso(30),
    });
    await insertItem({
      payload: {
        id: 'sale-b',
        device_id: 'D',
        local_ref: 'D-2',
        sold_at: pastIso(10),
        customer_id: null,
        shift_id: null,
        notes: null,
        discount: 0,
        items: [{ product_id: 'p1', quantity: 1 }],
        payments: [{ method: 'cash', amount: 650 }],
      },
      createdAt: pastIso(20),
    });

    const result = await processOutboxOnce();

    expect(result.processed).toBe(2);
    expect(result.failed).toBe(0);
    expect(result.stoppedByError).toBe(false);
    expect(await db.outbox.count()).toBe(0);
    const saleA = await db.localSales.get('sale-a');
    const saleB = await db.localSales.get('sale-b');
    expect(saleA?.synced).toBe(true);
    expect(saleB?.synced).toBe(true);
    // sale-a is older (30 min ago vs 20 min ago) so it is processed first.
    expect(saleA?.serverReceiptNo).toBe(1);
    expect(saleA?.serverTotalCents).toBe(65000);
  });

  it('a retryable error stops the cycle and backs off', async () => {
    const firstId = await insertItem({ createdAt: pastIso(30) });
    const secondId = await insertItem({ createdAt: pastIso(20) });

    rpcMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const result = await processOutboxOnce();

    expect(result.processed).toBe(0);
    expect(result.failed).toBe(0);
    expect(result.stoppedByError).toBe(true);
    const item = await db.outbox.get(firstId);
    expect(item?.status).toBe('pending');
    expect(item?.attempts).toBe(1);
    expect(item?.lastError).not.toBeNull();
    expect(new Date(item?.nextAttemptAt ?? 0).getTime()).toBeGreaterThan(Date.now());
    // Second item untouched.
    const second = await db.outbox.get(secondId);
    expect(second?.attempts).toBe(0);
    expect(rpcMock).toHaveBeenCalledTimes(1);
  });

  it('skips items still inside their backoff window, unless ignoreBackoff is set', async () => {
    const id = await insertItem({ createdAt: pastIso(30) });
    await db.outbox.update(id, {
      attempts: 3,
      nextAttemptAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    });

    const normal = await processOutboxOnce();
    expect(normal.processed).toBe(0);
    expect(rpcMock).not.toHaveBeenCalled();

    const forced = await processOutboxOnce({ ignoreBackoff: true });
    expect(forced.processed).toBe(1);
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(await db.outbox.get(id)).toBeUndefined();
  });

  it('a permanent error marks the item failed and continues', async () => {
    await seedLocalSale('sale-a');
    await seedLocalSale('sale-b');
    const firstId = await insertItem({
      payload: {
        id: 'sale-a',
        device_id: 'D',
        local_ref: 'D-1',
        sold_at: pastIso(10),
        customer_id: null,
        shift_id: null,
        notes: null,
        discount: 0,
        items: [{ product_id: 'p1', quantity: 1 }],
        payments: [{ method: 'cash', amount: 650 }],
      },
      createdAt: pastIso(30),
    });
    await insertItem({
      payload: {
        id: 'sale-b',
        device_id: 'D',
        local_ref: 'D-2',
        sold_at: pastIso(10),
        customer_id: null,
        shift_id: null,
        notes: null,
        discount: 0,
        items: [{ product_id: 'p1', quantity: 1 }],
        payments: [{ method: 'cash', amount: 650 }],
      },
      createdAt: pastIso(20),
    });

    rpcMock
      .mockResolvedValueOnce({
        data: null,
        error: {
          code: 'P0001',
          message: 'unknown product xyz',
          details: '',
          hint: '',
          toJSON: () => ({}),
          name: 'PostgrestError',
        },
      } as unknown as Parameters<typeof rpcMock.mockResolvedValueOnce>[0])
      .mockResolvedValue(validSaleResult);

    const result = await processOutboxOnce();

    expect(result.processed).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.stoppedByError).toBe(false);
    const failedSale = await db.localSales.get('sale-a');
    expect(failedSale?.failed).toBe(true);
    expect(failedSale?.syncError).toContain('no longer exists');
    const failedItem = await db.outbox.get(firstId);
    expect(failedItem?.status).toBe('failed');
    expect(failedItem?.attempts).toBe(1);
    const okSale = await db.localSales.get('sale-b');
    expect(okSale?.synced).toBe(true);
    expect(okSale?.serverReceiptNo).toBe(1);
    expect(okSale?.serverTotalCents).toBe(65000);
    const remaining = await db.outbox.toArray();
    expect(remaining.length).toBe(1);
    expect(remaining[0].id).toBe(firstId);
  });

  it('treats duplicate: true as success', async () => {
    await seedLocalSale('sale-x');
    await insertItem({ createdAt: pastIso(30) });

    rpcMock.mockResolvedValue({
      data: { id: 'sale-x', receipt_no: 9, total: '500.00', status: 'completed', duplicate: true },
      error: null,
      success: true,
      count: 0,
      status: 200,
      statusText: 'OK',
    } as const);

    const result = await processOutboxOnce();

    expect(result.processed).toBe(1);
    expect(await db.outbox.count()).toBe(0);
    const sale = await db.localSales.get('sale-x');
    expect(sale?.synced).toBe(true);
    expect(sale?.serverReceiptNo).toBe(9);
    expect(sale?.serverTotalCents).toBe(50000);
  });

  it('a corrupt payload is marked failed without crashing the engine', async () => {
    await db.outbox.put({
      id: 'corrupt-1',
      type: 'create_sale',
      payload: { junk: true },
      status: 'pending',
      attempts: 0,
      lastError: null,
      createdAt: pastIso(10),
      nextAttemptAt: pastIso(10),
      actorId: null,
    });
    const validId = await insertItem({ createdAt: pastIso(5) });

    const result = await processOutboxOnce();

    expect(result.failed).toBe(1);
    expect(result.processed).toBe(1);
    const corrupt = await db.outbox.get('corrupt-1');
    expect(corrupt?.status).toBe('failed');
    expect(corrupt?.lastError).toContain('Invalid payload');
    const valid = await db.outbox.get(validId);
    expect(valid).toBeUndefined();
  });

  it('retries the same sale id after a timeout (idempotent)', async () => {
    await seedLocalSale('sale-x');
    const firstId = await insertItem({ createdAt: pastIso(30) });
    rpcMock.mockRejectedValueOnce(new AppError('The request timed out.', 'TIMEOUT'));

    const first = await processOutboxOnce();
    expect(first.stoppedByError).toBe(true);

    const item = await db.outbox.get(firstId);
    item!.nextAttemptAt = pastIso(1); // force due
    await db.outbox.update(firstId, { nextAttemptAt: item!.nextAttemptAt });

    const second = await processOutboxOnce();
    expect(second.processed).toBe(1);
    const calls = rpcMock.mock.calls.map((c) => c[1]);
    expect(calls[0]).toEqual(calls[1]); // identical payload retried
    const sale = await db.localSales.get('sale-x');
    expect(sale?.synced).toBe(true);
  });
});
