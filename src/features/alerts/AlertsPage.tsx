/**
 * Alerts page (manager/owner).
 *
 * Lists low-stock / out-of-stock alerts from the `alerts` table (newest
 * first, limit 100), with product names from Dexie (`useProducts`).
 * Default filter is Unacknowledged; switch to All to see history.
 * Each row shows the product, a message ("Low: 4 left (reorder at 12)" /
 * "Out of stock"), the time, an Acknowledge button (`acknowledge_alert`,
 * online only) and a shortcut link to Restock that product.
 * Refreshes on `ALERT_EVENT` and `DATA_CHANGED_EVENT`; shows cached alerts
 * from `meta` when offline (ack disabled).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, EmptyState, PageHeader, useToast } from '@/components';
import { RequireRole, useAuth } from '@/auth';
import { useProducts } from '@/db/hooks';
import { setMeta } from '@/db/meta';
import { useMetaValue } from '@/db/hooks';
import {
  ALERT_EVENT,
  DATA_CHANGED_EVENT,
  type DataChangedDetail,
  useRealtimeEvent,
} from '@/sync/realtime';
import type { AlertRow } from '@/types/db';
import { formatDateTimeNairobi, timeAgo } from '@/lib/time';
import { withTimeout, friendlyError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import {
  alertBadgeColor,
  alertTypeLabel,
  formatAlertMessage,
  isUnacknowledged,
} from './alertHelpers';
import { EnablePushNotifications } from './push';

const ALERTS_CACHE_KEY = 'fpc:alerts:cache';
const PAGE_LIMIT = 100;

type AlertFilter = 'unacknowledged' | 'all';

const FILTER_CHIPS: Array<[AlertFilter, string]> = [
  ['unacknowledged', 'Unacknowledged'],
  ['all', 'All'],
];

export function AlertsPage(): JSX.Element {
  const { role } = useAuth();
  const isManager = role === 'owner' || role === 'manager';
  const toast = useToast();
  const products = useProducts();
  const productMap = useMemo(
    () => new Map((products ?? []).map((p) => [p.id, p.name])),
    [products],
  );
  const cachedAlerts = useMetaValue<AlertRow[]>(ALERTS_CACHE_KEY);

  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [filter, setFilter] = useState<AlertFilter>('unacknowledged');
  const [error, setError] = useState<string | null>(null);
  const [lastFetchedAt, setLastFetchedAt] = useState<number | null>(null);

  const fetchAlerts = useCallback(async (): Promise<void> => {
    if (!navigator.onLine) return;
    try {
      setError(null);
      const { data, error } = await withTimeout(
        supabase
          .from('alerts')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(PAGE_LIMIT),
        15_000,
      );
      if (error) throw error;
      const rows = (data ?? []).slice(0, PAGE_LIMIT) as AlertRow[];
      setAlerts(rows);
      setLastFetchedAt(Date.now());
      await setMeta(ALERTS_CACHE_KEY, rows);
    } catch (err) {
      setError(friendlyError(err, role));
    }
  }, [role]);

  useEffect(() => {
    if (!isManager) return;
    void fetchAlerts();
  }, [isManager, fetchAlerts]);

  useRealtimeEvent(ALERT_EVENT, () => {
    if (navigator.onLine) void fetchAlerts();
  });
  useRealtimeEvent<DataChangedDetail>(DATA_CHANGED_EVENT, (detail) => {
    if (navigator.onLine && detail.table === 'alerts') void fetchAlerts();
  });

  const acknowledgeAlert = useCallback(
    async (alert: AlertRow): Promise<void> => {
      if (!navigator.onLine) return;
      if (!isUnacknowledged(alert)) return;
      try {
        const { error } = await withTimeout(
          supabase.rpc('acknowledge_alert', { p_alert_id: alert.id }),
          15_000,
        );
        if (error) throw error;
        toast.success('Alert acknowledged.');
        void fetchAlerts();
      } catch (err) {
        toast.error(friendlyError(err, role));
      }
    },
    [role, fetchAlerts, toast],
  );

  const displayAlerts = navigator.onLine ? alerts : (cachedAlerts ?? []);
  const filtered = displayAlerts.filter(
    (a) => filter === 'all' || isUnacknowledged(a),
  );
  const unacknowledgedTotal = displayAlerts.filter(isUnacknowledged).length;
  const offline = !navigator.onLine;

  return (
    <RequireRole roles={['owner', 'manager']}>
      <div className="p-4 sm:p-6">
        <PageHeader
          title="Alerts"
          subtitle="Low stock and out of stock events from the stock ledger."
        />
        <div className="mt-4 flex gap-1 overflow-x-auto no-scrollbar pb-1">
          {FILTER_CHIPS.map(([value, label]) => {
            const showBadge =
              value === 'unacknowledged' && unacknowledgedTotal > 0;
            return (
              <Button
                key={value}
                variant={filter === value ? 'primary' : 'secondary'}
                size="md"
                onClick={() => setFilter(value)}
              >
                {label}
                {showBadge && <Badge color="red" size="sm">{unacknowledgedTotal}</Badge>}
              </Button>
            );
          })}
        </div>

        {error && (
          <div className="mt-4 p-3 rounded-lg bg-red/5 border border-red/20 text-sm text-red">
            {error}
          </div>
        )}

        {offline && (
          <div className="mt-4 p-3 rounded-lg bg-amber/5 border border-amber/20 text-sm text-amber">
            You're offline — showing cached alerts. Acknowledge when you're back online.
          </div>
        )}

        <div className="mt-4">
          {filtered.length === 0 ? (
            <EmptyState
              title={
                filter === 'all'
                  ? 'No alerts'
                  : unacknowledgedTotal === 0
                    ? 'No unacknowledged alerts'
                    : 'No unacknowledged alerts'
              }
              description={
                filter === 'all'
                  ? 'There are no alerts yet.'
                  : 'All caught up — every alert has been acknowledged.'
              }
            />
          ) : (
            <table className="w-full text-left border-collapse mt-3">
              <thead>
                <tr className="border-b border-white/10">
                  <th className="text-xs text-muted pb-3">Product</th>
                  <th className="text-xs text-muted pb-3">Alert</th>
                  <th className="text-xs text-muted pb-3">Time</th>
                  <th className="text-xs text-muted pb-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((alert) => {
                  const productName =
                    productMap.get(alert.product_id) ?? 'Unknown product';
                  const acknowledged = alert.acknowledged_at !== null;
                  return (
                    <tr key={alert.id} className="border-b border-white/10">
                      <td className="py-3">
                        <div className="font-semibold text-fg">{productName}</div>
                      </td>
                      <td className="py-3">
                        <Badge
                          color={alertBadgeColor(alert.alert_type)}
                          size="sm"
                        >
                          {alertTypeLabel(alert.alert_type)}
                        </Badge>
                        <div className="mt-1 text-sm text-fg">
                          {formatAlertMessage(alert)}
                        </div>
                      </td>
                      <td className="py-3 text-muted text-sm">
                        {formatDateTimeNairobi(alert.created_at)}
                      </td>
                      <td className="py-3 text-right">
                        <div className="flex flex-col sm:flex-row gap-2 items-end">
                          <Button
                            variant="danger"
                            size="sm"
                            disabled={offline || acknowledged}
                            onClick={() => void acknowledgeAlert(alert)}
                            title={
                              offline
                                ? "You're offline — acknowledge when back online."
                                : undefined
                            }
                          >
                            {acknowledged ? 'Acknowledged' : 'Acknowledge'}
                          </Button>
                          <Link
                            to={`/stock/restock?product=${alert.product_id}`}
                            className="min-h-tap inline-flex items-center gap-2 border border-border text-fg px-3 py-2 rounded-xl text-sm"
                          >
                            Restock
                          </Link>
                        </div>
                        {acknowledged && (
                          <p className="mt-1 text-[11px] text-muted">
                            Acknowledged {timeAgo(alert.acknowledged_at ?? '')}
                          </p>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {lastFetchedAt && !offline && (
            <p className="mt-3 text-[11px] text-muted">
              Last updated {timeAgo(String(lastFetchedAt))}
            </p>
          )}
        </div>

        <EnablePushNotifications />
      </div>
    </RequireRole>
  );
}
