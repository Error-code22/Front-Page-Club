/**
 * Payment mismatch helpers. `sales.payment_difference` is money collected
 * minus the server total (numeric in KES major units; non-zero = flagged).
 * All arithmetic happens in integer cents.
 */
import { formatKES, toCents, type MoneyInput } from '@/lib/money';

export interface MismatchRow {
  payment_difference?: MoneyInput;
  status?: string | null;
}

export interface MismatchSummary {
  count: number;
  totalDifferenceCents: number;
}

/** Convert `payment_difference` from DB units (KES) to integer cents. */
export function paymentDifferenceCents(value: MoneyInput): number {
  return toCents(value);
}

/** True when the collected money differs from the server total. */
export function hasPaymentMismatch(value: MoneyInput): boolean {
  return paymentDifferenceCents(value) !== 0;
}

/** Signed display value for a difference already in integer cents: "+KSh 50" / "-KSh 20". */
export function formatDifferenceCents(cents: number): string {
  const safe = Math.round(Number.isFinite(cents) ? cents : 0);
  return safe > 0 ? `+${formatKES(safe)}` : formatKES(safe);
}

/**
 * Count and total difference of non-voided sales whose payment_difference
 * is non-zero. Totals are signed (money collected minus server total).
 */
export function computeMismatchSummary(rows: readonly MismatchRow[]): MismatchSummary {
  let count = 0;
  let totalDifferenceCents = 0;
  for (const row of rows) {
    if (row.status === 'voided') continue;
    const cents = paymentDifferenceCents(row.payment_difference);
    if (cents === 0) continue;
    count += 1;
    totalDifferenceCents += cents;
  }
  return { count, totalDifferenceCents };
}
