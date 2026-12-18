/**
 * Customer tab balances.
 * Balances come from the RPC `get_customer_balances` (online, all staff can read)
 * and are cached in Dexie `meta` under `customer_balances` so the page shows
 * last-known values offline with a staleness hint.
 */
import { AppError, withTimeout } from '@/lib/errors';
import { nowIso } from '@/lib/time';
import { toCents } from '@/lib/money';
import { getMeta, setMeta } from '@/db/meta';
import { supabase } from '@/lib/supabase';
import { z } from 'zod';

export const CUSTOMER_BALANCES_KEY = 'customer_balances';

export interface CustomerBalance {
  customerId: string;
  name: string;
  phone: string | null;
  tabTotalCents: number;
  paidTotalCents: number;
  balanceCents: number;
}

type BalancesCache = { rows: CustomerBalance[]; updatedAt: string };

/** Number that may arrive as a JSON number or a numeric string (PostgREST numerics). */
const numeric = z.union([z.number(), z.string()]).transform((value) => Number(value));

const customerBalanceItemSchema = z.object({
  customer_id: z.string(),
  customer_name: z.string(),
  customer_phone: z.string().nullable(),
  tab_total: numeric,
  paid_total: numeric,
  balance: numeric,
});

/** Fetch fresh balances from the server and cache them. Online only. */
export async function refreshCustomerBalances(): Promise<CustomerBalance[]> {
  if (!navigator.onLine) {
    throw new AppError("You're offline — this needs internet.", 'OFFLINE');
  }
  const { data, error } = await withTimeout(
    supabase.rpc('get_customer_balances'),
    15_000,
  );
  if (error) throw error;
  const parsed = z.array(customerBalanceItemSchema).safeParse(data ?? []);
  if (!parsed.success) {
    throw new AppError('The server returned invalid balance data.', 'UNKNOWN');
  }
  const rows: CustomerBalance[] = parsed.data.map((row) => ({
    customerId: row.customer_id,
    name: row.customer_name,
    phone: row.customer_phone,
    tabTotalCents: toCents(row.tab_total),
    paidTotalCents: toCents(row.paid_total),
    balanceCents: toCents(row.balance),
  }));
  await setMeta(CUSTOMER_BALANCES_KEY, { rows, updatedAt: nowIso() });
  return rows;
}

/** Read the last cached balances (may be empty). */
export async function readCustomerBalancesCache(): Promise<CustomerBalance[]> {
  const raw = await getMeta<BalancesCache | null>(CUSTOMER_BALANCES_KEY, null);
  const rows = raw?.rows;
  if (!Array.isArray(rows)) return [];
  return rows.filter(
    (row): row is CustomerBalance =>
      typeof row.customerId === 'string' &&
      typeof row.name === 'string' &&
      typeof row.balanceCents === 'number',
  );
}
