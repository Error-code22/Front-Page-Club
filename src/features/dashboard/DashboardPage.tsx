/**
 * Dashboard — remote admin screen for managers and owners. Route: /dashboard.
 * Role-gated here (and by the shell route).
 *
 * - Date selector: Today / Yesterday / 7d / 30d / Custom (Africa/Nairobi days).
 * - Report views (security_invoker RLS). Last payload per filter key is cached
 *   in Dexie meta (dashboardCacheKey) and shown with an "Offline — showing last
 *   loaded data" banner when offline or when a fetch fails.
 * - Refresh button; CSV export of the selected range.
 * - recharts charts are lazy-loaded inside Suspense with a Skeleton fallback.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Badge, Button, EmptyState, PageHeader, SkeletonRows, useToast } from '@/components';
import { useAuth } from '@/auth';
import { useRealtimeEvent, DATA_CHANGED_EVENT } from '@/sync';
import { dashboardCacheKey, setMeta } from '@/db/meta';
import { useMetaValue } from '@/db/hooks';
import { supabase } from '@/lib/supabase';
import { friendlyError, withTimeout } from '@/lib/errors';
import { formatCentsPlain, formatKES, toCents } from '@/lib/money';
import {
  computeMismatchSummary,
  formatDifferenceCents,
  type MismatchSummary,
} from '@/lib/paymentMismatch';
import {
  addDaysNairobi,
  formatDayLabel,
  formatTimeNairobi,
  nairobiRange,
  nowIso,
  timeAgo,
  todayNairobi,
} from '@/lib/time';
import {
  computeDailySummary,
  computeMethodSplit,
  computeProfitCents,
  computeStaffPerformance,
  computeVoidsByUser,
  type SaleAggregateRow,
  type StaffPerf,
  type VoidByUser,
} from './dashboardHelpers';
import { dailySalesRows, exportCsv, productPerformanceRows, salesByMethodRows } from './csvExport';
import type {
  DailySalesRow,
  ProductPerformanceRow,
  SalesByMethodRow,
  ShiftRow,
  StockOverviewRow,
} from '@/types/db';

type DatePreset = 'today' | 'yesterday' | '7d' | '30d' | 'custom';

interface ShiftWithCashier extends ShiftRow {
  cashierName: string | null;
}

interface DashboardPayload {
  preset: DatePreset;
  from: string;
  to: string;
  loadedAt: string;
  daily: DailySalesRow[];
  methods: SalesByMethodRow[];
  products: ProductPerformanceRow[];
  lowStock: StockOverviewRow[];
  shifts: ShiftWithCashier[];
  staff: StaffPerf[];
  voidsByUser: VoidByUser[];
  mismatch: MismatchSummary;
}

const PRESETS: Array<[DatePreset, string]> = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['7d', '7 days'],
  ['30d', '30 days'],
  ['custom', 'Custom'],
];

const SHIFT_COLUMNS =
  'id,opened_at,closed_at,expected_cash,counted_cash,variance,notes,opened_by,opened_by:opened_by(full_name)';

const Charts = lazy(() => import('./DashboardCharts'));

function StatCard({
  title,
  value,
  sub,
}: {
  title: string;
  value: string;
  sub?: string;
}): JSX.Element {
  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <p className="text-xs text-muted">{title}</p>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="num font-bold text-fg text-xl">{value}</span>
        {sub && <span className="text-xs text-muted">{sub}</span>}
      </div>
    </div>
  );
}

function StaffTable({ rows }: { rows: readonly StaffPerf[] }): JSX.Element {
  if (rows.length === 0)
    return <p className="text-sm text-muted">No completed sales in this range.</p>;
  return (
    <table className="w-full text-left border-collapse">
      <thead>
        <tr className="border-b border-white/10">
          <th className="text-xs text-muted pb-3">Cashier</th>
          <th className="text-xs text-muted pb-3 text-right">Sales</th>
          <th className="text-xs text-muted pb-3 text-right">Revenue</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.cashierId} className="border-b border-white/10">
            <td className="py-3 text-muted">{r.cashierName}</td>
            <td className="py-3 text-right num text-muted">{r.salesCount}</td>
            <td className="py-3 text-right num text-muted">{formatKES(r.revenueCents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function VoidTable({ rows }: { rows: readonly VoidByUser[] }): JSX.Element {
  if (rows.length === 0)
    return <p className="text-sm text-muted">No voided sales in this range.</p>;
  return (
    <table className="w-full text-left border-collapse">
      <thead>
        <tr className="border-b border-white/10">
          <th className="text-xs text-muted pb-3">User</th>
          <th className="text-xs text-muted pb-3 text-right">Voids</th>
          <th className="text-xs text-muted pb-3 text-right">Value</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.userId} className="border-b border-white/10">
            <td className="py-3 text-muted">{r.userName}</td>
            <td className="py-3 text-right num text-muted">{r.count}</td>
            <td className="py-3 text-right num text-muted">{formatKES(r.valueCents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Fetch one dashboard payload for a Nairobi day range. All views are server-side; RLS applies. */
async function fetchDashboardData({
  preset,
  from,
  to,
}: {
  preset: DatePreset;
  from: string;
  to: string;
}): Promise<DashboardPayload> {
  const { fromIso, toIso } = nairobiRange(from, to);

  const [dailyRes, methodRes, productRes, stockRes, shiftsRes, salesRes] = await Promise.all([
    withTimeout(
      supabase
        .from('v_daily_sales')
        .select('*')
        .gte('day', from)
        .lte('day', to)
        .order('day', { ascending: true }),
      15_000,
    ),
    withTimeout(
      supabase
        .from('v_sales_by_method')
        .select('*')
        .gte('day', from)
        .lte('day', to)
        .order('day', { ascending: true }),
      15_000,
    ),
    withTimeout(
      supabase
        .from('v_product_performance')
        .select('*')
        .gte('day', from)
        .lte('day', to)
        .order('revenue', { ascending: false }),
      15_000,
    ),
    withTimeout(
      supabase
        .from('v_stock_overview')
        .select('*')
        .eq('is_active', true)
        .in('stock_status', ['low', 'out'])
        .order('quantity', { ascending: true }),
      15_000,
    ),
    withTimeout(
      supabase
        .from('shifts')
        .select(SHIFT_COLUMNS)
        .not('closed_at', 'is', null)
        .order('opened_at', { ascending: false })
        .limit(20),
      15_000,
    ),
    withTimeout(
      supabase
        .from('sales')
        .select(
          'id,total,payment_difference,status,sold_at,cashier_id,voided_by,cashier:cashier_id(full_name),voided:voided_by(full_name)',
        )
        .gte('sold_at', fromIso)
        .lte('sold_at', toIso)
        .order('sold_at', { ascending: false }),
      15_000,
    ),
  ]);

  for (const res of [dailyRes, methodRes, productRes, stockRes, shiftsRes, salesRes]) {
    if (res.error) throw res.error;
  }

  const daily = (dailyRes.data ?? []) as DailySalesRow[];
  const methods = (methodRes.data ?? []) as SalesByMethodRow[];
  const products = (productRes.data ?? []) as ProductPerformanceRow[];
  const lowStock = (stockRes.data ?? []) as StockOverviewRow[];
  const shifts = ((shiftsRes.data ?? []) as unknown as ShiftRow[]).map((s) => {
    const openedBy = (s as { opened_by?: { full_name?: string | null } | null }).opened_by;
    return {
      ...s,
      cashierName:
        openedBy && typeof openedBy === 'object' && 'full_name' in openedBy
          ? (openedBy.full_name ?? null)
          : null,
    };
  }) as unknown as ShiftWithCashier[];
  const sales = (salesRes.data ?? []) as unknown as SaleAggregateRow[];

  return {
    preset,
    from,
    to,
    loadedAt: nowIso(),
    daily,
    methods,
    products,
    lowStock,
    shifts,
    staff: computeStaffPerformance(sales),
    voidsByUser: computeVoidsByUser(sales),
    mismatch: computeMismatchSummary(sales),
  };
}

export function DashboardPage(): JSX.Element {
  const { status, isManager, role } = useAuth();
  const { show } = useToast();

  // All hooks must be called unconditionally before any early return.
  const [preset, setPreset] = useState<DatePreset>('today');
  const [customFrom, setCustomFrom] = useState(todayNairobi());
  const [customTo, setCustomTo] = useState(todayNairobi());
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const range = useMemo(() => {
    const today = todayNairobi();
    switch (preset) {
      case 'today':
        return { from: today, to: today };
      case 'yesterday':
        return { from: addDaysNairobi(today, -1), to: addDaysNairobi(today, -1) };
      case '7d':
        return { from: addDaysNairobi(today, -6), to: today };
      case '30d':
        return { from: addDaysNairobi(today, -29), to: today };
      default:
        return { from: customFrom || today, to: customTo || today };
    }
  }, [preset, customFrom, customTo]);
  const { from, to } = range;
  const cacheKey = useMemo(
    () => dashboardCacheKey(`dashboard:${preset}:${from}:${to}`),
    [preset, from, to],
  );

  const cached = useMetaValue<DashboardPayload | null>(cacheKey);
  const [payload, setPayload] = useState<DashboardPayload | null>(null);

  useEffect(() => {
    if (cached) setPayload(cached);
  }, [cached]);

  const loadFresh = useCallback(async (): Promise<boolean> => {
    if (!navigator.onLine) return false;
    setLoading(true);
    setFetchError(null);
    try {
      const fresh = await fetchDashboardData({ preset, from, to });
      setPayload(fresh);
      await setMeta(cacheKey, fresh);
      return true;
    } catch (err) {
      const msg = friendlyError(err, role);
      setFetchError(msg);
      show(msg, 'error');
      return false;
    } finally {
      setLoading(false);
    }
  }, [cacheKey, preset, from, to, role, show]);

  // Refresh when stock/products change (realtime event from the sync layer).
  useRealtimeEvent(DATA_CHANGED_EVENT, () => {
    void loadFresh();
  });

  useEffect(() => {
    (async () => {
      if (!navigator.onLine) return;
      await loadFresh();
    })();
  }, [loadFresh]);

  const handleRefresh = useCallback(async (): Promise<void> => {
    const ok = await loadFresh();
    if (ok) show('Dashboard refreshed.', 'success');
  }, [loadFresh, show]);

  const handleExportAll = useCallback((): void => {
    if (!payload) return;
    exportCsv(`front-page-club-daily-sales-${from}.csv`, dailySalesRows(payload.daily));
    exportCsv(`front-page-club-sales-by-method-${from}.csv`, salesByMethodRows(payload.methods));
    exportCsv(
      `front-page-club-product-performance-${from}.csv`,
      productPerformanceRows(payload.products),
    );
    show('Exporting CSV files…', 'info');
  }, [payload, from, show]);

  const summary = useMemo(() => computeDailySummary(payload?.daily ?? []), [payload?.daily]);
  const split = useMemo(() => computeMethodSplit(payload?.methods ?? []), [payload?.methods]);
  const profitCents = useMemo(
    () => computeProfitCents(payload?.products ?? []),
    [payload?.products],
  );
  const totalMethodCents = split.cash + split.mpesa + split.card + split.tab;
  const mismatch: MismatchSummary = payload?.mismatch ?? { count: 0, totalDifferenceCents: 0 };
  const shareOf = (cents: number): string =>
    totalMethodCents > 0 ? `${Math.round((cents / totalMethodCents) * 100)}%` : '0%';

  const online = navigator.onLine;
  const banner = payload
    ? !online
      ? 'Offline — showing last loaded data.'
      : fetchError
        ? 'Refresh failed — showing last loaded data.'
        : null
    : null;

  // Early returns AFTER all hooks.
  if (status === 'loading') {
    return (
      <div className="p-4 sm:p-6">
        <PageHeader title="Dashboard" />
        <div className="mt-8 flex flex-col items-center justify-center py-20">
          <SkeletonRows count={3} className="space-y-3" />
        </div>
      </div>
    );
  }

  if (!isManager) {
    return (
      <div className="p-4 sm:p-6">
        <PageHeader title="Dashboard" />
        <div className="mt-10 flex flex-col items-center justify-center text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-danger" aria-hidden="true" />
          <h3 className="mt-3 text-lg font-bold text-fg">Manager or owner only</h3>
          <p className="mt-1 text-sm text-muted">
            Your role ({role ?? '—'}) cannot open this screen.
          </p>
          <Link
            to="/"
            className="mt-6 min-h-tap inline-flex items-center gap-2 bg-brand text-brand-fg px-4 py-2 rounded-xl font-semibold text-sm"
          >
            Go to Sell
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title="Dashboard"
        subtitle={`${formatDayLabel(from)} – ${formatDayLabel(to)}`}
        actions={
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            <Button
              onClick={handleRefresh}
              disabled={loading}
              loading={loading}
              leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            >
              Refresh
            </Button>
            <Button variant="secondary" onClick={handleExportAll} disabled={loading || !payload}>
              Export CSV
            </Button>
          </div>
        }
      />

      {banner && payload && (
        <div className="mt-4 rounded-lg border border-amber/20 bg-amber/10 p-3 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber" aria-hidden="true" />
          <div className="text-sm text-amber leading-snug">
            <p className="font-semibold">{banner}</p>
            <p className="mt-1 text-xs text-muted">
              Loaded {timeAgo(payload.loadedAt)}. Reconnect and tap Refresh to update.
            </p>
          </div>
        </div>
      )}

      {/* Date selector */}
      <section className="mt-4 rounded-2xl border border-border bg-surface p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex gap-2 overflow-x-auto no-scrollbar">
            {PRESETS.map(([value, label]) => (
              <Button
                key={value}
                variant={preset === value ? 'primary' : 'secondary'}
                onClick={() => setPreset(value)}
              >
                {label}
              </Button>
            ))}
          </div>
          {preset === 'custom' && (
            <div className="flex gap-3 flex-col sm:flex-row items-end">
              <div className="flex flex-col gap-1 min-w-[150px]">
                <label className="text-xs text-muted">From</label>
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="min-h-tap w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm text-fg focus:border-brand focus:outline-none"
                />
              </div>
              <div className="flex flex-col gap-1 min-w-[150px]">
                <label className="text-xs text-muted">To</label>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="min-h-tap w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm text-fg focus:border-brand focus:outline-none"
                />
              </div>
              <Button onClick={handleRefresh}>Show range</Button>
            </div>
          )}
        </div>
        <p className="mt-3 text-xs text-muted">All figures use Africa/Nairobi day boundaries.</p>
      </section>

      {!payload ? (
        <div className="mt-6">
          <SkeletonRows count={6} className="space-y-3" />
          <SkeletonRows count={3} className="space-y-3 mt-4" />
        </div>
      ) : (
        <>
          {/* Key numbers */}
          <section className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <StatCard
              title="Revenue"
              value={formatKES(summary.revenueCents)}
              sub={`${summary.salesCount} sale${summary.salesCount === 1 ? '' : 's'}`}
            />
            <StatCard
              title="Avg sale"
              value={formatKES(summary.avgCents)}
              sub={summary.salesCount > 0 ? 'per sale' : '—'}
            />
            <StatCard
              title="Voids"
              value={String(summary.voidsCount)}
              sub={formatKES(summary.voidsValueCents)}
            />
            <StatCard title="Discounts" value={formatKES(summary.discountsCents)} />
            <StatCard title="Cash" value={formatCentsPlain(split.cash)} sub={shareOf(split.cash)} />
            <StatCard
              title="M-Pesa"
              value={formatCentsPlain(split.mpesa)}
              sub={shareOf(split.mpesa)}
            />
            <StatCard title="Card" value={formatCentsPlain(split.card)} sub={shareOf(split.card)} />
            <StatCard title="Tab" value={formatCentsPlain(split.tab)} sub={shareOf(split.tab)} />
            <StatCard
              title="Profit"
              value={
                profitCents >= 0
                  ? `+${formatCentsPlain(profitCents)}`
                  : `-${formatCentsPlain(Math.abs(profitCents))}`
              }
              sub="Revenue − cost"
            />
            <StatCard
              title="Sales with mismatch"
              value={String(mismatch.count)}
              sub={formatDifferenceCents(mismatch.totalDifferenceCents)}
            />
          </section>

          {/* Charts (lazy) */}
          <section className="mt-6">
            <h3 className="text-sm font-semibold text-fg mb-4">Charts</h3>
            <Suspense fallback={<SkeletonRows count={3} className="space-y-3" />}>
              <Charts
                daily={payload.daily}
                methods={payload.methods}
                products={payload.products}
                profitCents={profitCents}
              />
            </Suspense>
          </section>

          {/* Low / out of stock */}
          <section className="mt-6 rounded-2xl border border-border bg-surface p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-fg">Low / out of stock</h3>
              <Link to="/stock" className="text-xs text-brand underline">
                View all stock
              </Link>
            </div>
            {payload.lowStock.length === 0 ? (
              <EmptyState
                title="Stock levels look good"
                description="No low or out of stock products."
                className="mt-3"
              />
            ) : (
              <div className="space-y-2">
                {payload.lowStock.map((p) => (
                  <Link
                    key={p.product_id}
                    to={`/stock/restock?product=${p.product_id}`}
                    className="block min-h-tap rounded-xl border border-border bg-surface-2 p-3 sm:flex sm:items-center sm:justify-between hover:bg-surface-3 transition-colors"
                  >
                    <div className="mb-2 sm:mb-0">
                      <div className="font-semibold text-fg">{p.name}</div>
                      <div className="text-[11px] text-muted">
                        {p.sku ?? p.barcode ?? '—'} · {p.quantity} {p.unit}
                      </div>
                    </div>
                    <Badge color={p.stock_status === 'out' ? 'red' : 'amber'} size="sm">
                      {p.stock_status === 'out'
                        ? 'Out of stock'
                        : `Low (≤ ${p.low_stock_threshold})`}
                    </Badge>
                  </Link>
                ))}
              </div>
            )}
            <p className="mt-3 text-xs text-muted">Refreshes automatically when stock changes.</p>
          </section>

          {/* Cash-up variances */}
          <section className="mt-6 rounded-2xl border border-border bg-surface p-4 sm:p-5">
            <h3 className="text-sm font-semibold text-fg mb-3">
              Cash-up variances (recent closed shifts)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10">
                    <th className="text-xs text-muted pb-3">Opened</th>
                    <th className="text-xs text-muted pb-3">Cashier</th>
                    <th className="text-xs text-muted pb-3 text-right">Opening float</th>
                    <th className="text-xs text-muted pb-3 text-right">Expected</th>
                    <th className="text-xs text-muted pb-3 text-right">Counted</th>
                    <th className="text-xs text-muted pb-3 text-right">Variance</th>
                    <th className="text-xs text-muted pb-3">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {payload.shifts.map((s) => {
                    const varianceCents = toCents(s.variance ?? 0);
                    const color = varianceCents > 0 ? 'green' : varianceCents < 0 ? 'red' : 'gray';
                    return (
                      <tr key={s.id} className="border-b border-white/10">
                        <td className="py-3 text-muted">{formatTimeNairobi(s.opened_at)}</td>
                        <td className="py-3 text-muted">{s.cashierName ?? '—'}</td>
                        <td className="py-3 text-right num text-muted">
                          {formatKES(toCents(s.opening_float))}
                        </td>
                        <td className="py-3 text-right num text-muted">
                          {s.expected_cash == null ? '—' : formatKES(toCents(s.expected_cash))}
                        </td>
                        <td className="py-3 text-right num text-muted">
                          {s.counted_cash == null ? '—' : formatKES(toCents(s.counted_cash))}
                        </td>
                        <td
                          className={`py-3 text-right num font-semibold text-${color}-600 dark:text-${color}-400`}
                        >
                          {varianceCents >= 0 ? '+' : ''}
                          {formatKES(varianceCents)}
                        </td>
                        <td className="py-3 text-muted truncate max-w-[140px]">{s.notes ?? '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {payload.shifts.length === 0 && (
              <p className="mt-3 text-xs text-muted">No closed shifts yet.</p>
            )}
          </section>

          {/* Staff performance + voids */}
          <section className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
              <h3 className="text-sm font-semibold text-fg mb-3">Sales by cashier</h3>
              <StaffTable rows={payload.staff} />
            </div>
            <div className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
              <h3 className="text-sm font-semibold text-fg mb-3">Voids by user</h3>
              <VoidTable rows={payload.voidsByUser} />
            </div>
          </section>
        </>
      )}
    </div>
  );
}
