import { describe, expect, it } from 'vitest';
import {
  centsToInput,
  changeDueCents,
  computeDiscountCents,
  computeSubtotalCents,
  computeTotalCents,
  formatCentsPlain,
  formatKES,
  fromCents,
  lineTotalCents,
  parseAmountToCents,
  paymentsTotalCents,
  remainderCents,
  sumCents,
  toCents,
} from './money';

describe('toCents / fromCents', () => {
  it('parses numbers and decimal strings exactly', () => {
    expect(toCents(300)).toBe(30000);
    expect(toCents(19.99)).toBe(1999);
    expect(toCents('19.99')).toBe(1999);
    expect(toCents('1,200.50')).toBe(120050);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents('0.005')).toBe(1);
    expect(toCents('-5.5')).toBe(-550);
    expect(toCents(null)).toBe(0);
    expect(toCents(undefined)).toBe(0);
    expect(toCents('')).toBe(0);
    expect(toCents('abc')).toBe(0);
    expect(toCents(Number.NaN)).toBe(0);
  });

  it('round-trips cents to shillings', () => {
    expect(fromCents(30000)).toBe(300);
    expect(fromCents(1999)).toBe(19.99);
    expect(fromCents(1)).toBe(0.01);
    expect(toCents(fromCents(125050))).toBe(125050);
  });
});

describe('formatKES', () => {
  it('formats whole shillings without decimals', () => {
    expect(formatKES(30000)).toBe('KSh 300');
    expect(formatKES(125000)).toBe('KSh 1,250');
    expect(formatKES(0)).toBe('KSh 0');
  });

  it('formats cents when needed', () => {
    expect(formatKES(125050)).toBe('KSh 1,250.50');
    expect(formatKES(5)).toBe('KSh 0.05');
  });

  it('handles negatives and the symbol option', () => {
    expect(formatKES(-500)).toBe('-KSh 5');
    expect(formatKES(125050, { symbol: false })).toBe('1,250.50');
    expect(formatCentsPlain(30000)).toBe('300.00');
  });
});

describe('cart totals and rounding', () => {
  it('computes line totals and subtotal in integer cents', () => {
    expect(lineTotalCents(30000, 2)).toBe(60000);
    expect(lineTotalCents(3333, 3)).toBe(9999);
    expect(
      computeSubtotalCents([
        { unitPriceCents: 30000, quantity: 2 },
        { unitPriceCents: 8050, quantity: 1 },
      ]),
    ).toBe(68050);
  });

  it('sums without floating point drift', () => {
    expect(sumCents([10, 20, 30])).toBe(60);
    expect(sumCents([1999, 1999, 1999, 1])).toBe(5998);
  });

  it('clamps discounts between 0 and subtotal', () => {
    expect(computeDiscountCents(10000, 500)).toBe(500);
    expect(computeDiscountCents(10000, -50)).toBe(0);
    expect(computeDiscountCents(10000, 20000)).toBe(10000);
    expect(computeTotalCents(100000, 10000)).toBe(90000);
    expect(computeTotalCents(100000, 500000)).toBe(0);
  });
});

describe('payments split and change', () => {
  it('sums split payments', () => {
    const payments = [{ amountCents: 30000 }, { amountCents: 25050 }];
    expect(paymentsTotalCents(payments)).toBe(55050);
    expect(remainderCents(60000, payments)).toBe(4950);
    expect(remainderCents(50000, payments)).toBe(0);
  });

  it('computes cash change due', () => {
    expect(changeDueCents(60000, 100000)).toBe(40000);
    expect(changeDueCents(60000, 60000)).toBe(0);
    expect(changeDueCents(60000, 50000)).toBe(0);
  });
});

describe('input parsing', () => {
  it('parses number-pad text', () => {
    expect(parseAmountToCents('1000')).toBe(100000);
    expect(parseAmountToCents('1250.5')).toBe(125050);
    expect(parseAmountToCents('0.05')).toBe(5);
    expect(parseAmountToCents('')).toBeNull();
    expect(parseAmountToCents('.')).toBeNull();
    expect(parseAmountToCents('12.345')).toBeNull();
    expect(parseAmountToCents('abc')).toBeNull();
  });

  it('formats cents back to input text', () => {
    expect(centsToInput(120000)).toBe('1200');
    expect(centsToInput(125050)).toBe('1250.50');
    expect(centsToInput(5)).toBe('0.05');
  });
});
