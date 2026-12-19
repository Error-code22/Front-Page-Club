/**
 * Pure helpers for the audit log viewer: action labels, filtering, and short
 * summaries of the `details` JSON payload. No network, no Supabase.
 */
import type { AuditLogRow } from '@/types/db';

/** Human-friendly label for an audit action. Free-text actions pass through. */
export function auditActionLabel(action: string): string {
  const labels: Record<string, string> = {
    product_updated: 'Product updated',
    sale_discount: 'Discount applied',
    sale_voided: 'Sale voided',
    stock_adjustment: 'Stock adjusted',
    stock_spoilage: 'Stock spoiled',
    stocktake: 'Stock counted',
    profile_updated: 'Staff updated',
    staff_created: 'Staff created',
    settings_updated: 'Settings updated',
  };
  return labels[action] ?? action.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Short human summary built from the `details` JSONB payload. */
export function auditDetailsSummary(details: Record<string, unknown> | null | undefined): string {
  if (!details || typeof details !== 'object') return '';
  const keys = Object.keys(details);
  if (keys.length === 0) return '';

  const d = details as Record<string, unknown>;

  if ('old_price' in d && 'new_price' in d) {
    return `Price changed: ${d.old_price} → ${d.new_price}`;
  }
  if ('reason' in d && 'total' in d) {
    return `Voided — ${d.reason} (total ${d.total})`;
  }
  if ('quantity' in d && 'reason' in d) {
    return `${d.reason} — qty ${d.quantity}`;
  }
  if ('system' in d && 'counted' in d && 'delta' in d) {
    return `Stock count: system ${d.system}, counted ${d.counted}, delta ${d.delta}`;
  }
  if ('discount' in d && 'subtotal' in d) {
    return `Discount ${d.discount} on subtotal ${d.subtotal}`;
  }

  // Fallback: show the first few key/value pairs briefly.
  const first = keys
    .slice(0, 3)
    .map((k) => `${k}=${String(d[k])}`)
    .join(', ');
  return first.length > 60 ? first.slice(0, 57) + '…' : first;
}

/** Filter audit rows by action substring (case-insensitive) and/or entity. */
export function filterAuditRows(
  rows: AuditLogRow[],
  { action, entity }: { action?: string; entity?: string },
): AuditLogRow[] {
  const actionTerm = (action ?? '').toLowerCase().trim();
  const entityTerm = (entity ?? '').toLowerCase().trim();
  return rows.filter((row) => {
    if (actionTerm && !row.action.toLowerCase().includes(actionTerm)) return false;
    if (entityTerm && !row.entity.toLowerCase().includes(entityTerm)) return false;
    return true;
  });
}

/** Distinct actions present in the rows, for a filter select. */
export function distinctActions(rows: AuditLogRow[]): string[] {
  return Array.from(new Set(rows.map((r) => r.action))).sort();
}

/** Distinct entities present in the rows, for a filter select. */
export function distinctEntities(rows: AuditLogRow[]): string[] {
  return Array.from(new Set(rows.map((r) => r.entity))).sort();
}
