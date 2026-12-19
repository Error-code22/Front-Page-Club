import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/dexie';
import { META, getMeta, setMeta } from '@/db/meta';
import { cursorFloor, pullAll } from './pull';

interface PullResult {
  data: Record<string, unknown>[] | null;
  error: null;
}

interface QueryLog {
  table: string;
  gteColumn: string | null;
  gteValue: string | null;
  range: [number, number] | null;
}

const server = vi.hoisted(() => {
  type Row = Record<string, unknown>;

  class FakeQuery implements PromiseLike<PullResult> {
    private orders: { column: string; ascending: boolean }[] = [];
    private floor: { column: string; value: string } | null = null;
    private rangeSpec: [number, number] | null = null;
    private readonly table: string;

    constructor(table: string) {
      this.table = table;
    }

    select(_columns: string): this {
      return this;
    }

    order(column: string, options?: { ascending?: boolean }): this {
      this.orders.push({ column, ascending: options?.ascending ?? true });
      return this;
    }

    gte(column: string, value: string): this {
      this.floor = { column, value };
      return this;
    }

    range(start: number, end: number): this {
      this.rangeSpec = [start, end];
      return this;
    }

    then<TResult1 = PullResult, TResult2 = never>(
      onfulfilled?: ((value: PullResult) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ): Promise<TResult1 | TResult2> {
      return this.execute().then(onfulfilled, onrejected);
    }

    private execute(): Promise<PullResult> {
      queries.push({
        table: this.table,
        gteColumn: this.floor?.column ?? null,
        gteValue: this.floor?.value ?? null,
        range: this.rangeSpec,
      });

      let rows = (tables[this.table] ?? []).map((row) => ({ ...row }));

      if (this.floor) {
        const { column, value } = this.floor;
        const floorMs = Date.parse(value);
        rows = rows.filter((row) => {
          const raw = row[column];
          if (typeof raw !== 'string') return false;
          const ms = Date.parse(raw);
          if (Number.isFinite(ms) && Number.isFinite(floorMs)) return ms >= floorMs;
          return raw >= value;
        });
      }

      const orders = [...this.orders];
      rows.sort((a, b) => {
        for (const order of orders) {
          const av = a[order.column];
          const bv = b[order.column];
          if (av === bv) continue;
          const cmp = String(av ?? '') < String(bv ?? '') ? -1 : 1;
          return order.ascending ? cmp : -cmp;
        }
        return 0;
      });

      if (this.rangeSpec) {
        rows = rows.slice(this.rangeSpec[0], this.rangeSpec[1] + 1);
      }

      return Promise.resolve({ data: rows, error: null });
    }
  }

  const tables: Record<string, Row[]> = {};
  const queries: QueryLog[] = [];

  return {
    tables,
    queries,
    from: (table: string) => new FakeQuery(table),
    getSession: () =>
      Promise.resolve({
        data: { session: { access_token: 'test-token' } },
        error: null,
      }),
  };
});

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: server.from,
    auth: { getSession: server.getSession },
  },
}));

function makeProduct(id: string, updatedAt: string): Record<string, unknown> {
  return {
    id,
    category_id: null,
    name: `Product ${id}`,
    sku: null,
    barcode: null,
    unit: 'piece',
    price: 100,
    track_stock: true,
    low_stock_threshold: 5,
    is_active: true,
    image_url: null,
    created_at: '2026-01-01T08:00:00.000Z',
    updated_at: updatedAt,
  };
}

beforeEach(async () => {
  vi.clearAllMocks();
  server.tables.products = [];
  server.tables.stock_levels = [];
  server.tables.categories = [];
  server.tables.customers = [];
  server.tables.settings = [];
  server.queries.length = 0;
  await Promise.all([
    db.products.clear(),
    db.stockLevels.clear(),
    db.categories.clear(),
    db.customers.clear(),
    db.settings.clear(),
    db.meta.clear(),
  ]);
});

describe('cursorFloor', () => {
  it('subtracts the 2-minute overlap from an ISO cursor', () => {
    expect(cursorFloor('2026-01-01T10:00:00.000Z')).toBe('2026-01-01T09:58:00.000Z');
  });

  it('falls back to the cursor itself when it is not a valid date', () => {
    expect(cursorFloor('not-a-date')).toBe('not-a-date');
  });
});

describe('pullAll incremental paging', () => {
  it('upserts every row when rows share the same updated_at across a page boundary', async () => {
    const sameTimestamp = '2026-01-01T10:00:00.000Z';
    const total = 1205;
    server.tables.products = Array.from({ length: total }, (_, index) =>
      makeProduct(`p-${String(index).padStart(4, '0')}`, sameTimestamp),
    );

    await pullAll();

    const count = await db.products.count();
    expect(count).toBe(total);
    expect(await db.products.get('p-0000')).toBeTruthy();
    expect(await db.products.get('p-1000')).toBeTruthy();
    expect(await db.products.get('p-1204')).toBeTruthy();

    const productQueries = server.queries.filter((q) => q.table === 'products');
    expect(productQueries.length).toBe(2);
    expect(productQueries[0]?.range).toEqual([0, 999]);
    expect(productQueries[1]?.range).toEqual([1000, 1999]);
    expect(await getMeta<string | null>(META.cursorProducts, null)).toBe(sameTimestamp);
  });

  it('pulls a late-committing row slightly older than the cursor and ignores older rows', async () => {
    const cursor = '2026-01-01T10:00:00.000Z';
    await setMeta(META.cursorProducts, cursor);

    server.tables.products = [
      makeProduct('p-old', '2026-01-01T09:50:00.000Z'),
      makeProduct('p-late', '2026-01-01T09:59:00.000Z'),
      makeProduct('p-current', cursor),
    ];

    await pullAll();

    expect(await db.products.get('p-late')).toBeTruthy();
    expect(await db.products.get('p-current')).toBeTruthy();
    expect(await db.products.get('p-old')).toBeUndefined();

    const firstQuery = server.queries.find((q) => q.table === 'products');
    expect(firstQuery?.gteColumn).toBe('updated_at');
    expect(firstQuery?.gteValue).toBe('2026-01-01T09:58:00.000Z');
    // Cursor never moves backwards because of the overlap re-read.
    expect(await getMeta<string | null>(META.cursorProducts, null)).toBe(cursor);

    // A newer row advances the cursor; the next floor is relative to it.
    server.tables.products.push(makeProduct('p-newer', '2026-01-01T10:05:00.000Z'));
    await pullAll();

    expect(await db.products.get('p-newer')).toBeTruthy();
    expect(await getMeta<string | null>(META.cursorProducts, null)).toBe(
      '2026-01-01T10:05:00.000Z',
    );
    const secondPullFloor = server.queries.filter((q) => q.table === 'products').at(-1);
    expect(secondPullFloor?.gteValue).toBe('2026-01-01T09:58:00.000Z');

    // The next pull uses a floor relative to the advanced cursor.
    await pullAll();
    const thirdPullFloor = server.queries.filter((q) => q.table === 'products').at(-1);
    expect(thirdPullFloor?.gteValue).toBe('2026-01-01T10:03:00.000Z');
  });
});
