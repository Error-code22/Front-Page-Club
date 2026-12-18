/**
 * Pure helpers for the alerts feature: alert message formatting and
 * acknowledgement state. No UI, no network — easy to unit test.
 */
import type { AlertRow, AlertType } from '@/types/db';

export function alertTypeLabel(alertType: AlertType): string {
  return alertType === 'out_of_stock' ? 'Out of stock' : 'Low stock';
}

export function alertBadgeColor(alertType: AlertType): 'red' | 'amber' {
  return alertType === 'out_of_stock' ? 'red' : 'amber';
}

/**
 * Human-readable one-line message for an alert row, e.g.
 * "Low: 4 left (reorder at 12)" or "Out of stock".
 */
export function formatAlertMessage(alert: {
  alert_type: AlertType;
  quantity_at_time: number;
  threshold_at_time: number;
}): string {
  if (alert.alert_type === 'out_of_stock') return 'Out of stock';
  return `Low: ${alert.quantity_at_time} left (reorder at ${alert.threshold_at_time})`;
}

export function isUnacknowledged(alert: Pick<AlertRow, 'acknowledged_at'>): boolean {
  return alert.acknowledged_at === null;
}
