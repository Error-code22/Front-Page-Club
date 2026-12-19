import { describe, expect, it } from 'vitest';
import type { AlertType } from '@/types/db';
import {
  alertBadgeColor,
  alertTypeLabel,
  formatAlertMessage,
  isUnacknowledged,
} from './alertHelpers';

const alert = (
  overrides: Partial<{
    alert_type: AlertType;
    quantity_at_time: number;
    threshold_at_time: number;
  }> = {},
) => ({
  alert_type: 'low_stock' as AlertType,
  quantity_at_time: 4,
  threshold_at_time: 12,
  ...overrides,
});

describe('formatAlertMessage', () => {
  it('formats a low-stock alert', () => {
    expect(formatAlertMessage(alert({ quantity_at_time: 4, threshold_at_time: 12 }))).toBe(
      'Low: 4 left (reorder at 12)',
    );
  });

  it('formats an out-of-stock alert', () => {
    expect(
      formatAlertMessage(
        alert({ alert_type: 'out_of_stock', quantity_at_time: 0, threshold_at_time: 5 }),
      ),
    ).toBe('Out of stock');
  });
});

describe('alertTypeLabel', () => {
  it('maps alert types to labels', () => {
    expect(alertTypeLabel('low_stock')).toBe('Low stock');
    expect(alertTypeLabel('out_of_stock')).toBe('Out of stock');
  });
});

describe('alertBadgeColor', () => {
  it('maps alert types to badge colors', () => {
    expect(alertBadgeColor('low_stock')).toBe('amber');
    expect(alertBadgeColor('out_of_stock')).toBe('red');
  });
});

describe('isUnacknowledged', () => {
  it('is true when acknowledged_at is null', () => {
    expect(isUnacknowledged({ acknowledged_at: null })).toBe(true);
  });

  it('is false when acknowledged', () => {
    expect(isUnacknowledged({ acknowledged_at: '2026-12-18T20:15:00+03:00' })).toBe(false);
  });
});
