/**
 * Pure helpers for the customers feature.
 * Money stays in integer cents; no floating point for totals.
 */
import { formatKES } from '@/lib/money';

export interface BalanceView {
  label: string;
  hint: string;
  /** Tailwind colour token suffix used with `text-<color>-600 dark:text-<color>-400`. */
  color: 'gray' | 'green' | 'amber' | 'red' | 'blue' | 'brand';
}

/**
 * A customer's tab balance is `tab_total - paid_total` from `get_customer_balances`.
 * Positive => the customer owes money (outstanding tab).
 * Zero => cleared. Negative => credit (prepaid).
 */
export function balanceView(balanceCents: number): BalanceView {
  if (balanceCents > 0) {
    return {
      label: 'Outstanding',
      hint: `Customer owes ${formatKES(balanceCents)}`,
      color: 'amber',
    };
  }
  if (balanceCents < 0) {
    return {
      label: 'Credit',
      hint: `Customer has prepaid ${formatKES(-balanceCents)}`,
      color: 'blue',
    };
  }
  return { label: 'Cleared', hint: 'No outstanding balance', color: 'green' };
}

export interface VarianceView {
  label: string;
  color: 'gray' | 'green' | 'red';
}

export function varianceView(varianceCents: number): VarianceView {
  if (varianceCents > 0) return { label: 'Over', color: 'green' };
  if (varianceCents < 0) return { label: 'Short', color: 'red' };
  return { label: 'Balanced', color: 'gray' };
}

/** Strip everything but digits from a phone number (for display/matching only). */
export function phoneDigits(phone: string | null): string {
  return phone ? phone.replace(/\D/g, '') : '';
}
