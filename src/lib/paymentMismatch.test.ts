import { describe, expect, it } from 'vitest';
import {
  computeMismatchSummary,
  formatDifferenceCents,
  hasPaymentMismatch,
  paymentDifferenceCents,
} from './paymentMismatch';

describe('paymentDifferenceCents', () => {
  it('converts DB numeric values (number or string) to cents', () => {
    expect(paymentDifferenceCents(50)).toBe(5000);
    expect(paymentDifferenceCents('50.25')).toBe(5025);
    expect(paymentDifferenceCents(-20.5)).toBe(-2050);
  });

  it('treats null/undefined/garbage as zero', () => {
    expect(paymentDifferenceCents(null)).toBe(0);
    expect(paymentDifferenceCents(undefined)).toBe(0);
    expect(paymentDifferenceCents('nonsense')).toBe(0);
  });
});

describe('hasPaymentMismatch', () => {
  it('is true only for a non-zero difference', () => {
    expect(hasPaymentMismatch(0)).toBe(false);
    expect(hasPaymentMismatch('0.00')).toBe(false);
    expect(hasPaymentMismatch(0.01)).toBe(true);
    expect(hasPaymentMismatch(-10)).toBe(true);
  });
});

describe('formatDifferenceCents', () => {
  it('shows an explicit plus sign for positive differences', () => {
    expect(formatDifferenceCents(5000)).toBe('+KSh 50');
    expect(formatDifferenceCents(-2050)).toBe('-KSh 20.50');
    expect(formatDifferenceCents(0)).toBe('KSh 0');
  });
});

describe('computeMismatchSummary', () => {
  it('counts flagged completed sales and sums signed differences', () => {
    const summary = computeMismatchSummary([
      { status: 'completed', payment_difference: 50 },
      { status: 'completed', payment_difference: '-20.50' },
      { status: 'completed', payment_difference: 0 },
      { status: 'completed' },
      { status: 'voided', payment_difference: 100 },
    ]);
    expect(summary).toEqual({ count: 2, totalDifferenceCents: 2950 });
  });

  it('returns zeroes when nothing is flagged', () => {
    expect(computeMismatchSummary([])).toEqual({ count: 0, totalDifferenceCents: 0 });
    expect(computeMismatchSummary([{ status: 'completed', payment_difference: 0 }])).toEqual({
      count: 0,
      totalDifferenceCents: 0,
    });
  });
});
