import { describe, expect, it } from 'vitest';
import { receiptToText } from './receiptText';
import type { ReceiptData } from '@/types/domain';

const baseData = (overrides: Partial<ReceiptData> = {}): ReceiptData => ({
  saleId: 'sale-1',
  localRef: 'TAB-TEST-000001',
  receiptNo: 42,
  status: 'completed',
  soldAt: '2026-12-18T20:15:00+03:00',
  cashierName: 'Mary',
  clubName: 'Front Page Club',
  footer: 'Thank you, come again!',
  lines: [
    { name: 'Tusker Lager 500ml', quantity: 2, unitPriceCents: 30000, lineTotalCents: 60000 },
    { name: 'Water 500ml', quantity: 1, unitPriceCents: 5000, lineTotalCents: 5000 },
  ],
  subtotalCents: 65000,
  discountCents: 0,
  totalCents: 65000,
  payments: [{ method: 'cash', amountCents: 65000, tenderedCents: 100000 }],
  changeCents: 35000,
  ...overrides,
});

describe('receiptToText', () => {
  it('renders a complete 58 mm receipt', () => {
    const text = receiptToText(baseData(), '58');
    for (const row of text.split('\n')) {
      expect(row.length).toBeLessThanOrEqual(32);
    }
    expect(text).toContain('FRONT PAGE CLUB');
    expect(text).toContain('Thank you, come again!');
    expect(text).toContain('Tusker Lager 500ml');
    expect(text).toContain('600.00');
    expect(text).toContain('Total');
    expect(text).toContain('650.00');
    expect(text).toContain('Change');
    expect(text).toContain('350.00');
  });

  it('fits 80 mm paper (42 columns)', () => {
    const text = receiptToText(baseData(), '80');
    for (const row of text.split('\n')) {
      expect(row.length).toBeLessThanOrEqual(42);
    }
  });

  it('shows discount and voided status', () => {
    const text = receiptToText(
      baseData({
        discountCents: 5000,
        totalCents: 60000,
        status: 'voided',
        voidReason: 'Customer changed mind',
      }),
    );
    expect(text).toContain('Discount');
    expect(text).toContain('VOIDED');
    expect(text).toContain('Customer changed mind');
  });

  it('renders M-Pesa payment with reference', () => {
    const text = receiptToText(
      baseData({
        payments: [
          { method: 'mpesa', amountCents: 65000, reference: 'MP123ABC', status: 'pending' },
        ],
        changeCents: 0,
      }),
    );
    expect(text).toContain('M-Pesa');
    expect(text).toContain('MP123ABC');
    expect(text).toContain('[pending]');
  });

  it('omits change line when there is no change', () => {
    const text = receiptToText(baseData({ changeCents: 0 }));
    expect(text).not.toContain('Change');
  });

  it('omits discount line when discount is zero', () => {
    const text = receiptToText(baseData());
    expect(text).not.toContain('Discount');
  });
});
