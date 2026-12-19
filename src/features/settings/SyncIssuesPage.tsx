/**
 * Sync Issues: outbox queue for all roles.
 * Cashiers see only their own items (actorId === their userId, or actorId null);
 * managers and owners see all. Retry failed/pending items, sync now, and
 * export unsynced sales as JSON.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, EmptyState, PageHeader, useToast } from '@/components';
import { useAuth } from '@/auth';
import { useOutboxItems } from '@/db/hooks';
import { useSyncStatus, useClockDriftWarning } from '@/sync';
import { exportUnsyncedSales, retryOutboxItem, syncNow } from '@/sync';
import { friendlyError } from '@/lib/errors';
import {
  filterOutboxByRole,
  outboxErrorSummary,
  outboxStatusColor,
  outboxStatusLabel,
  outboxTypeLabel,
} from './outboxHelpers';
import type { OutboxItem } from '@/types/domain';
import type { UserRole } from '@/types/db';
import { Download } from 'lucide-react';

export function SyncIssuesPage(): JSX.Element {
  const { role, profile } = useAuth();
  const { show } = useToast();
  const itemsRaw = useOutboxItems();
  const { pendingCount, failedCount, unsyncedSalesCount } = useSyncStatus();
  const clockDrift = useClockDriftWarning();
  const userId = profile?.userId ?? null;

  const [syncing, setSyncing] = useState(false);
  const [exporting, setExporting] = useState(false);

  const items: OutboxItem[] = useMemo(() => {
    const all = itemsRaw ?? [];
    return filterOutboxByRole(all, { role: role as UserRole, userId });
  }, [itemsRaw, role, userId]);

  const handleRetry = async (id: string): Promise<void> => {
    try {
      await retryOutboxItem(id);
      show('Retry scheduled.', 'success');
    } catch (err) {
      show(friendlyError(err, role), 'error');
    }
  };

  const handleSyncNow = async (): Promise<void> => {
    setSyncing(true);
    try {
      const result = await syncNow();
      if (result.ok) {
        show('Sync complete.', 'success');
      } else {
        show(result.error ?? 'Sync finished with errors.', 'warning');
      }
    } catch (err) {
      show(friendlyError(err, role), 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleExport = async (): Promise<void> => {
    setExporting(true);
    try {
      const count = await exportUnsyncedSales();
      show(
        count === 0
          ? 'Nothing unsynced to export.'
          : `Exported ${count} unsynced sale${count === 1 ? '' : 's'}.`,
        'success',
      );
    } catch (err) {
      show(friendlyError(err, role), 'error');
    } finally {
      setExporting(false);
    }
  };

  const timeAgoShort = (iso: string): string => {
    try {
      return new Date(iso).toLocaleString('en-KE', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'Africa/Nairobi',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="p-4 sm:p-6">
      <PageHeader title="Sync issues" subtitle="Outbox queue and offline actions" />

      {clockDrift && (
        <div className="mt-4 rounded-xl border border-warning/30 bg-warning/10 p-3 text-warning-700 dark:text-warning-300 text-sm">
          <p className="font-semibold">Clock drift warning</p>
          <p className="mt-1 text-xs">
            {clockDrift} Sales recorded while the device clock is off may sync with the wrong time.
          </p>
        </div>
      )}

      <div className="mt-4 flex items-center justify-between">
        <span className="text-sm text-muted">
          {pendingCount} waiting &bull; {failedCount} failed &bull; {unsyncedSalesCount} sale
          {unsyncedSalesCount === 1 ? '' : 's'} not yet on the server
        </span>
        <div className="flex gap-2">
          <Button onClick={handleSyncNow} disabled={syncing} loading={syncing} size="sm">
            Sync now
          </Button>
          <Button
            onClick={handleExport}
            disabled={exporting}
            loading={exporting}
            variant="secondary"
            size="sm"
            leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}
          >
            Export unsynced sales
          </Button>
        </div>
      </div>

      {items.length === 0 && !clockDrift && (
        <EmptyState
          title="Queue is clean"
          description="Everything made on this device has reached the server."
        />
      )}

      {items.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10">
                <th className="text-xs text-muted pb-3">Type</th>
                <th className="text-xs text-muted pb-3">Created</th>
                <th className="text-xs text-muted pb-3 text-right">Status</th>
                <th className="text-xs text-muted pb-3 text-right">Attempts</th>
                <th className="text-xs text-muted pb-3 text-left">Error</th>
                <th className="text-xs text-muted pb-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const color = outboxStatusColor(item.status);
                return (
                  <tr key={item.id} className="border-b border-white/10">
                    <td className="py-3 text-muted">{outboxTypeLabel(item.type)}</td>
                    <td className="py-3 text-muted">{timeAgoShort(item.createdAt)}</td>
                    <td className="py-3 text-right num text-muted">
                      <Badge color={color} size="sm">
                        {outboxStatusLabel(item.status)}
                      </Badge>
                    </td>
                    <td className="py-3 text-right num text-muted">{item.attempts}</td>
                    <td className="py-3 text-muted truncate max-w-[220px]">
                      {outboxErrorSummary(item.lastError) || '—'}
                    </td>
                    <td className="py-3 text-right">
                      <div className="flex items-center gap-1">
                        {(item.status === 'failed' || item.status === 'pending') && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleRetry(item.id)}
                          >
                            Retry
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Link
        to="/settings"
        className="mt-4 inline-flex items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm font-semibold text-fg hover:bg-surface-3"
      >
        ← Back to settings
      </Link>
    </div>
  );
}
