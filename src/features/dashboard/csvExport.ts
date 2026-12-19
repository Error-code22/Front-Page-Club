/**
 * Client-side CSV export for dashboard reports. Builds CSV text from data
 * already fetched for the selected range and triggers a browser download.
 * No network, no server round trip.
 */
import { formatCentsPlain, toCents } from '@/lib/money';
import type { DailySalesRow, ProductPerformanceRow, SalesByMethodRow } from '@/types/db';
import { topProductsByRevenue } from './dashboardHelpers';
import type { StaffPerf, VoidByUser } from './dashboardHelpers';

/** Quote a CSV field when it contains commas, quotes or newlines. */
export function escapeCsv(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Build CSV text: one header row, then one row per record. */
export function buildCsv(
  headers: readonly string[],
  rows: readonly Record<string, unknown>[],
): string {
  const lines: string[] = [headers.map(escapeCsv).join(',')];
  for (const row of rows) {
    lines.push(headers.map((header) => escapeCsv(row[header])).join(','));
  }
  return lines.join('\n');
}

/** Build a downloadable blob and click it. */
function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.style.display = 'none';
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

/**
 * Export `rows` as `filename`. Rows must share the same keys (first row
 * defines the header). Triggers a browser file download.
 */
export function exportCsv(filename: string, rows: readonly Record<string, unknown>[]): void {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  downloadCsv(filename, buildCsv(headers, rows));
}

/** Rows for the daily sales summary CSV. */
export function dailySalesRows(daily: readonly DailySalesRow[]): Record<string, unknown>[] {
  return daily.map((d) => ({
    Day: d.day,
    Sales: d.sales_count,
    'Revenue (KES)': formatCentsPlain(toCents(d.revenue)),
    'Discounts (KES)': formatCentsPlain(toCents(d.discounts)),
    Voids: d.voided_count,
    'Void value (KES)': formatCentsPlain(toCents(d.voided_total)),
  }));
}

/** Rows for the sales-by-method CSV (aggregated across the range). */
export function salesByMethodRows(methods: readonly SalesByMethodRow[]): Record<string, unknown>[] {
  const totals: Record<string, number> = { cash: 0, mpesa: 0, card: 0, tab: 0 };
  for (const m of methods) {
    totals[m.method] = (totals[m.method] ?? 0) + toCents(m.amount);
  }
  const overall = totals.cash + totals.mpesa + totals.card + totals.tab;
  return [
    { Method: 'Cash', 'Amount (KES)': formatCentsPlain(totals.cash) },
    { Method: 'M-Pesa', 'Amount (KES)': formatCentsPlain(totals.mpesa) },
    { Method: 'Card', 'Amount (KES)': formatCentsPlain(totals.card) },
    { Method: 'Tab', 'Amount (KES)': formatCentsPlain(totals.tab) },
    { Method: 'Total', 'Amount (KES)': formatCentsPlain(overall) },
  ];
}

/** Rows for the product performance CSV (top 10 by revenue). */
export function productPerformanceRows(
  products: readonly ProductPerformanceRow[],
): Record<string, unknown>[] {
  return topProductsByRevenue(products).map((p) => ({
    Product: p.product_name,
    'Units sold': p.units_sold,
    'Revenue (KES)': formatCentsPlain(toCents(p.revenue)),
    'Profit (KES)': formatCentsPlain(toCents(p.profit)),
  }));
}

/** Rows for the staff performance CSV. */
export function staffPerformanceRows(staff: readonly StaffPerf[]): Record<string, unknown>[] {
  return staff.map((s) => ({
    Cashier: s.cashierName,
    Sales: s.salesCount,
    'Revenue (KES)': formatCentsPlain(s.revenueCents),
  }));
}

/** Rows for the voids-by-user CSV. */
export function voidsByUserRows(voids: readonly VoidByUser[]): Record<string, unknown>[] {
  return voids.map((v) => ({
    User: v.userName,
    Voids: v.count,
    'Value (KES)': formatCentsPlain(v.valueCents),
  }));
}
