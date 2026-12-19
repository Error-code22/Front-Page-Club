/**
 * Audit log viewer (owner only).
 * Read-only table from `audit_log` with action/date filters, pagination, and
 * actor names resolved from `profiles`. Online-only.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, EmptyState, PageHeader } from '@/components';
import { useAuth } from '@/auth';
import { supabase } from '@/lib/supabase';
import { friendlyError, withTimeout } from '@/lib/errors';
import { formatDateTimeNairobi } from '@/lib/time';
import {
  auditActionLabel,
  auditDetailsSummary,
  distinctActions,
  distinctEntities,
  filterAuditRows,
} from './auditHelpers';
import type { AuditLogRow } from '@/types/db';

const PAGE_SIZE = 100;

export function AuditLogPage(): JSX.Element {
  const { isOwner, role } = useAuth();
  const [rows, setRows] = useState<AuditLogRow[]>([]);
  const [actors, setActors] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [actionFilter, setActionFilter] = useState('');
  const [entityFilter, setEntityFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const loadPage = useCallback(
    async (nextOffset: number, append: boolean): Promise<void> => {
      setLoading(true);
      setError(null);
      try {
        const { data, error: err } = await withTimeout(
          supabase
            .from('audit_log')
            .select('*')
            .order('created_at', { ascending: false })
            .range(nextOffset, nextOffset + PAGE_SIZE - 1),
          15_000,
        );
        if (err) throw err;
        const fetched = (data ?? []) as AuditLogRow[];
        setRows((prev) => (append ? [...prev, ...fetched] : fetched));
        setOffset(nextOffset + fetched.length);

        // Resolve actor names.
        const actorIds = [...new Set(fetched.map((r) => r.actor_id).filter(Boolean))];
        if (actorIds.length > 0) {
          const { data: profs } = await supabase
            .from('profiles')
            .select('id, full_name')
            .in('id', actorIds);
          const map = new Map<string, string>();
          for (const p of profs ?? []) map.set(p.id, p.full_name ?? 'Staff');
          setActors((prev) => new Map([...prev, ...map]));
        }
      } catch (err) {
        setError(friendlyError(err, role));
      } finally {
        setLoading(false);
      }
    },
    [role],
  );

  useEffect(() => {
    setOffset(0);
    void loadPage(0, false);
  }, [loadPage]);

  const loadMore = (): void => {
    void loadPage(offset, true);
  };

  const allActions = useMemo(() => distinctActions(rows), [rows]);
  const allEntities = useMemo(() => distinctEntities(rows), [rows]);

  const filtered = useMemo(() => {
    return filterAuditRows(rows, {
      action: actionFilter || undefined,
      entity: entityFilter || undefined,
    });
  }, [rows, actionFilter, entityFilter]);

  const dateFiltered = useMemo(() => {
    if (!fromDate && !toDate) return filtered;
    return filtered.filter((r) => {
      const d = r.created_at.slice(0, 10);
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    });
  }, [filtered, fromDate, toDate]);

  const actorName = (actorId: string | null): string => {
    if (!actorId) return 'system';
    return actors.get(actorId) ?? 'Staff';
  };

  // Owner-only gate (rendered after all hooks, so hook order is stable).
  if (!isOwner) {
    return (
      <div className="p-4 sm:p-6">
        <PageHeader title="Audit log" />
        <div className="mt-6 flex flex-col items-center justify-center py-20 text-center">
          <p className="text-sm text-muted">Audit log is owner-only.</p>
          <Link
            to="/"
            className="mt-6 min-h-tap inline-flex items-center gap-2 bg-brand text-brand-fg px-4 py-2 rounded-xl font-semibold text-sm"
          >
            Back to till
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader title="Audit log" subtitle="Who changed what" />
      {!navigator.onLine && (
        <div className="mt-4 rounded-xl border border-danger/20 bg-danger/10 p-3 text-danger text-sm">
          You&apos;re offline — the audit log is online-only.
        </div>
      )}
      {error && (
        <div className="mt-4 rounded-xl border border-danger/20 bg-danger/10 p-3 text-danger text-sm">
          {error}
        </div>
      )}
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="space-y-2">
          <label className="text-xs text-muted">Action</label>
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
          >
            <option value="">All actions</option>
            {allActions.map((a) => (
              <option key={a} value={a}>
                {auditActionLabel(a)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <label className="text-xs text-muted">Entity</label>
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
          >
            <option value="">All entities</option>
            {allEntities.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2 flex items-end">
          <label className="text-xs text-muted">From</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
          />
        </div>
        <div className="space-y-2 flex items-end">
          <label className="text-xs text-muted">To</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
          />
        </div>
      </div>
      <div className="mt-2 flex gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setActionFilter('');
            setEntityFilter('');
            setFromDate('');
            setToDate('');
          }}
        >
          Clear filters
        </Button>
      </div>

      {dateFiltered.length === 0 && (
        <EmptyState
          title="No audit entries"
          description="No audit log entries match the current filters."
        />
      )}

      {dateFiltered.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10">
                <th className="text-xs text-muted pb-3">Time</th>
                <th className="text-xs text-muted pb-3">Actor</th>
                <th className="text-xs text-muted pb-3">Action</th>
                <th className="text-xs text-muted pb-3">Entity</th>
                <th className="text-xs text-muted pb-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody>
              {dateFiltered.map((r) => (
                <tr key={r.id} className="border-b border-white/10">
                  <td className="py-3 text-muted">{formatDateTimeNairobi(r.created_at)}</td>
                  <td className="py-3 text-muted">{actorName(r.actor_id)}</td>
                  <td className="py-3 text-sm text-fg">{auditActionLabel(r.action)}</td>
                  <td className="py-3 text-sm text-muted truncate max-w-[140px]">{r.entity}</td>
                  <td
                    className="py-3 text-muted max-w-[260px] truncate"
                    title={auditDetailsSummary(r.details) || JSON.stringify(r.details)}
                  >
                    {auditDetailsSummary(r.details) || JSON.stringify(r.details)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {dateFiltered.length > 0 && offset < rows.length && (
        <div className="mt-4">
          <Button onClick={loadMore} size="sm" loading={loading}>
            Load more
          </Button>
        </div>
      )}

      <div className="mt-6">
        <Link
          to="/settings"
          className="min-h-tap inline-flex items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm font-semibold text-fg hover:bg-surface-3"
        >
          ← Back to settings
        </Link>
      </div>
    </div>
  );
}
