/**
 * Pure helpers for the Sync Issues page: outbox type labels, role-based
 * filtering, and short error summaries. No network, no Supabase.
 */
import type { OutboxItem } from '@/types/domain';
import type { UserRole } from '@/types/db';

export const OUTBOX_TYPE_LABELS: Record<string, string> = {
  create_sale: 'Sale',
  open_shift: 'Open shift',
  close_shift: 'Close shift',
  add_customer: 'Add customer',
  record_tab_payment: 'Tab payment',
};

/** Friendly label for an outbox item type. Unknown types pass through capitalized. */
export function outboxTypeLabel(type: string): string {
  return (
    OUTBOX_TYPE_LABELS[type] ?? type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

/** Status badge color for an outbox item. */
export function outboxStatusColor(
  status: 'pending' | 'sending' | 'failed',
): 'blue' | 'amber' | 'red' {
  if (status === 'failed') return 'red';
  if (status === 'sending') return 'amber';
  return 'blue';
}

/** Status label for an outbox item. */
export function outboxStatusLabel(status: 'pending' | 'sending' | 'failed'): string {
  if (status === 'failed') return 'Failed';
  if (status === 'sending') return 'Sending';
  return 'Waiting';
}

/**
 * Role-based filtering: cashiers see only their own items (actorId === userId
 * or actorId null); managers and owners see all.
 */
export function filterOutboxByRole(
  items: OutboxItem[],
  { role, userId }: { role: UserRole; userId: string | null },
): OutboxItem[] {
  if (role === 'owner' || role === 'manager') return items;
  return items.filter((item) => item.actorId === null || item.actorId === userId);
}

/** Short display of the last error (truncated). */
export function outboxErrorSummary(lastError: string | null | undefined): string {
  if (!lastError) return '';
  return lastError.length > 90 ? lastError.slice(0, 87) + '…' : lastError;
}
