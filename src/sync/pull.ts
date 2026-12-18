/**
 * Best-effort pull from Supabase into Dexie:
 * - products / stock_levels incrementally via `updated_at` cursors in meta;
 * - categories / customers / settings fully refreshed.
 * Silent when offline or without a session; per-table failures never throw.
 */
import { db } from '@/db/dexie';
import { META, getMeta, setMeta } from '@/db/meta';
import { withTimeout } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { nowIso } from '@/lib/time';
import { notifyStatusChanged } from './internalState';
import {
  categoryRowSchema,
  customerRowSchema,
  productRowSchema,
  settingRowSchema,
  stockLevelRowSchema,
} from './payloads';
import type { ZodTypeAny, infer as ZodInfer } from 'zod';
import type { SettingRow } from '@/types/db';

const PAGE_SIZE = 1000;
const REQUEST_TIMEOUT_MS = 15_000;

function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function parseRows<S extends ZodTypeAny>(schema: S, data: unknown): ZodInfer<S>[] {
  if (!Array.isArray(data)) return [];
  const rows: ZodInfer<S>[] = [];
  for (const raw of data) {
    const parsed = schema.safeParse(raw);
    if (parsed.success) rows.push(parsed.data);
  }
  return rows;
}

function maxUpdatedAt(data: unknown[]): string | null {
  let max: string | null = null;
  for (const raw of data) {
    if (typeof raw !== 'object' || raw === null) continue;
    const value = (raw as { updated_at?: unknown }).updated_at;
    if (typeof value === 'string' && value !== '' && (max === null || value > max)) {
      max = value;
    }
  }
  return max;
}

async function pullIncremental<S extends ZodTypeAny>(opts: {
  table: 'products' | 'stock_levels';
  schema: S;
  cursorKey: string;
  save: (rows: ZodInfer<S>[]) => Promise<void>;
}): Promise<void> {
  const stored = await getMeta<unknown>(opts.cursorKey, null);
  let cursor: string | null = typeof stored === 'string' && stored !== '' ? stored : null;

  for (;;) {
    const base = supabase
      .from(opts.table)
      .select('*')
      .order('updated_at', { ascending: true })
      .limit(PAGE_SIZE);
    const query = cursor !== null ? base.gt('updated_at', cursor) : base;
    const { data, error } = await withTimeout(query, REQUEST_TIMEOUT_MS);
    if (error) throw error;
    const raw = Array.isArray(data) ? data : [];
    const page = parseRows(opts.schema, raw);
    if (page.length > 0) await opts.save(page);

    const max = maxUpdatedAt(raw);
    if (raw.length < PAGE_SIZE || max === null || (cursor !== null && max <= cursor)) break;
    cursor = max;
    await setMeta(opts.cursorKey, cursor);
  }
}

async function pullProducts(): Promise<void> {
  await pullIncremental({
    table: 'products',
    schema: productRowSchema,
    cursorKey: META.cursorProducts,
    save: async (rows) => {
      await db.products.bulkPut(rows);
    },
  });
}

async function pullStockLevels(): Promise<void> {
  await pullIncremental({
    table: 'stock_levels',
    schema: stockLevelRowSchema,
    cursorKey: META.cursorStockLevels,
    save: async (rows) => {
      await db.stockLevels.bulkPut(rows);
    },
  });
}

async function fetchAllRows<S extends ZodTypeAny>(
  table: 'categories' | 'customers' | 'settings',
  schema: S,
): Promise<ZodInfer<S>[]> {
  const { data, error } = await withTimeout(
    supabase.from(table).select('*'),
    REQUEST_TIMEOUT_MS,
  );
  if (error) throw error;
  return parseRows(schema, data);
}

async function pullCategories(): Promise<void> {
  const rows = await fetchAllRows('categories', categoryRowSchema);
  await db.transaction('rw', db.categories, async () => {
    const keep = new Set(rows.map((row) => row.id));
    const localIds = await db.categories.toCollection().primaryKeys();
    const stale = localIds.filter((id) => !keep.has(id));
    if (stale.length > 0) await db.categories.bulkDelete(stale);
    if (rows.length > 0) await db.categories.bulkPut(rows);
  });
}

async function pullCustomers(): Promise<void> {
  const rows = await fetchAllRows('customers', customerRowSchema);
  await db.transaction('rw', db.customers, async () => {
    const keep = new Set(rows.map((row) => row.id));
    const localIds = await db.customers.toCollection().primaryKeys();
    const stale = localIds.filter((id) => !keep.has(id));
    if (stale.length > 0) await db.customers.bulkDelete(stale);
    if (rows.length > 0) await db.customers.bulkPut(rows);
  });
}

async function pullSettings(): Promise<void> {
  const rows = await fetchAllRows('settings', settingRowSchema);
  const settings: SettingRow[] = rows.map((row) => ({
    key: row.key,
    value: row.value,
    updated_at: row.updated_at ?? nowIso(),
  }));
  await db.transaction('rw', db.settings, async () => {
    await db.settings.clear();
    if (settings.length > 0) await db.settings.bulkPut(settings);
  });
}

async function refreshTable(task: () => Promise<void>): Promise<boolean> {
  try {
    await task();
    return true;
  } catch {
    return false;
  }
}

export async function pullAll(): Promise<void> {
  if (!isOnline()) return;

  try {
    const { data, error } = await withTimeout(supabase.auth.getSession(), REQUEST_TIMEOUT_MS);
    if (error || !data.session) return;
  } catch {
    return;
  }

  let succeeded = false;
  if (await refreshTable(pullProducts)) succeeded = true;
  if (await refreshTable(pullStockLevels)) succeeded = true;
  if (await refreshTable(pullCategories)) succeeded = true;
  if (await refreshTable(pullCustomers)) succeeded = true;
  if (await refreshTable(pullSettings)) succeeded = true;

  if (succeeded) {
    try {
      await setMeta(META.lastPullAt, nowIso());
    } catch {
      // Ignore meta write errors.
    }
    notifyStatusChanged();
  }
}
