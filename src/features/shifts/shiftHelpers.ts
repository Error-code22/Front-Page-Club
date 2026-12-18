/**
 * Pure helpers for the shifts feature.
 * Money stays in integer cents; variance is counted − expected.
 */
import { formatKES } from '@/lib/money';

export interface VarianceView {
  label: string;
  color: 'gray' | 'green' | 'red';
}

export function varianceView(varianceCents: number): VarianceView {
  if (varianceCents > 0) return { label: 'Over', color: 'green' };
  if (varianceCents < 0) return { label: 'Short', color: 'red' };
  return { label: 'Balanced', color: 'gray' };
}

export function formatMoney(cents: number | null | undefined): string {
  return cents == null ? '—' : formatKES(cents);
}
