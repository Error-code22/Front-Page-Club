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
// Re-read a 2-minute overlap before the stored cursor so rows that commit late
// (with a slightly older updated_at than the cursor) are never skipped.
// Upserts are idempotent, so re-reading rows is safe.
const CURSOR_OVERLAP_MS = 2 * 60 * 1000;
// Safety cap so offset paging always terminates (~100k rows per pull).
const MAX_PAGES = 100;

function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

/** Cursor minus the safe overlap, or the cursor itself if it is not a valid date. */
export function cursorFloor(cursor: string): string {
  const parsed = Date.parse(cursor);
  if (!Number.isFinite(parsed)) return cursor;
  return new Date(parsed - CURSOR_OVERLAP_MS).toISOString();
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
  tieBreaker: 'id' | 'product_id';
  save: (rows: ZodInfer<S>[]) => Promise<void>;
}): Promise<void> {
  const stored = await getMeta<unknown>(opts.cursorKey, null);
  const storedCursor = typeof stored === 'string' && stored !== '' ? stored : null;
  // Floor is fixed for the whole pull so offset paging stays consistent.
  const floor = storedCursor !== null ? cursorFloor(storedCursor) : null;
  let cursor = storedCursor;

  let offset = 0;
  for (let pageNo = 0; pageNo < MAX_PAGES; pageNo += 1) {
    const base = supabase
      .from(opts.table)
      .select('*')
      .order('updated_at', { ascending: true })
      .order(opts.tieBreaker, { ascending: true });
    const filtered = floor !== null ? base.gte('updated_at', floor) : base;
    const { data, error } = await withTimeout(
      filtered.range(offset, offset + PAGE_SIZE - 1),
      REQUEST_TIMEOUT_MS,
    );
    if (error) throw error;
    const raw = Array.isArray(data) ? data : [];
    const page = parseRows(opts.schema, raw);
    if (page.length > 0) await opts.save(page);

    // Advance the stored cursor forward only; re-read overlap rows must never
    // move it backwards.
    const max = maxUpdatedAt(raw);
    if (max !== null && (cursor === null || max > cursor)) {
      cursor = max;
      await setMeta(opts.cursorKey, cursor);
    }

    if (raw.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
}

async function pullProducts(): Promise<void> {
  await pullIncremental({
    table: 'products',
    schema: productRowSchema,
    cursorKey: META.cursorProducts,
    tieBreaker: 'id',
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
    tieBreaker: 'product_id',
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
