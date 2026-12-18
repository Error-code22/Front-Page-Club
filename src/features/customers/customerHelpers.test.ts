/** Pure helper tests for the customers feature. */
import { describe, expect, it } from 'vitest';
import { balanceView, phoneDigits, varianceView } from './customerHelpers';

describe('balanceView', () => {
  it('shows outstanding for a positive balance', () => {
    expect(balanceView(125000)).toEqual({
      label: 'Outstanding',
      hint: 'Customer owes KSh 1,250',
      color: 'amber',
    });
  });
  it('shows cleared for zero', () => {
    expect(balanceView(0)).toEqual({
      label: 'Cleared',
      hint: 'No outstanding balance',
      color: 'green',
    });
  });
  it('shows credit for a negative balance', () => {
    expect(balanceView(-30000)).toEqual({
      label: 'Credit',
      hint: 'Customer has prepaid KSh 300',
      color: 'blue',
    });
  });
});

describe('varianceView', () => {
  it('marks positive variance as over', () => {
    expect(varianceView(5000)).toEqual({ label: 'Over', color: 'green' });
  });
  it('marks negative variance as short', () => {
    expect(varianceView(-5000)).toEqual({ label: 'Short', color: 'red' });
  });
  it('marks zero as balanced', () => {
    expect(varianceView(0)).toEqual({ label: 'Balanced', color: 'gray' });
  });
});

describe('phoneDigits', () => {
  it('strips formatting characters', () => {
    expect(phoneDigits('+254 700 123-456')).toBe('254700123456');
  });
  it('returns empty string for null', () => {
    expect(phoneDigits(null)).toBe('');
  });
  it('returns empty string for empty', () => {
    expect(phoneDigits('')).toBe('');
  });
});
