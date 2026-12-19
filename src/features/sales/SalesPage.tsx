/**
 * Sales history page (T8).
 * - Cashier: today's sales on this device (+ own server sales when online) with
 *   sync badges; tap to reprint / share a receipt.
 * - Manager/owner: any Nairobi date range, cashier + payment-method + voided
 *   filters, totals, and the void flow (online only).
 * Local sales are read from Dexie; server sales are queried online and the last
 * manager query is cached in Dexie meta for offline display.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, EmptyState, PageHeader, SkeletonRows, useToast } from '@/components';
import { useAuth } from '@/auth';
import { useDevicePreferences, useLocalSales, useSettings } from '@/db/hooks';
import { getMeta, setMeta } from '@/db/meta';
import { supabase } from '@/lib/supabase';
import { withTimeout, friendlyError } from '@/lib/errors';
import { formatKES } from '@/lib/money';
import { formatDifferenceCents } from '@/lib/paymentMismatch';
import {
  addDaysNairobi,
  formatDateNairobi,
  formatTimeNairobi,
  nairobiRange,
  nowIso,
  todayNairobi,
  timeAgo,
} from '@/lib/time';
import type { LocalSale } from '@/types/domain';
import { PAYMENT_METHODS } from '@/types/db';
import type { PaymentMethod } from '@/types/db';
import { pullAll } from '@/sync';
import {
  computeSaleTotals,
  mergeCashierSales,
  serverSaleToListItem,
  syncBadgeColor,
  todaysLocalSales,
} from './salesHelpers';
import type { SaleListItem, ServerSale } from './salesHelpers';
import { ReceiptViewer } from './ReceiptViewer';
import { VoidConfirm } from './VoidConfirm';

const SALES_CACHE_PREFIX = 'sales_cache:';

type RangeType = 'today' | 'yesterday' | '7days' | 'custom';

const RANGE_CHIPS: Array<[RangeType, string]> = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['7days', '7 days'],
  ['custom', 'Custom'],
];

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  mpesa: 'M-Pesa',
  card: 'Card',
  tab: 'Tab',
};

function StatCard({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="p-3 rounded-xl border border-border bg-surface-2">
      <div className="text-xs text-muted">{label}</div>
      <div className="num font-bold text-lg text-fg">{value}</div>
    </div>
  );
}

function SaleRow({
  item,
  isManager,
  onTap,
}: {
  item: SaleListItem;
  isManager: boolean;
  onTap: (item: SaleListItem) => void;
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={() => onTap(item)}
      className="min-h-tap flex flex-col sm:flex-row sm:items-start gap-2 px-3 py-3 rounded-xl border border-border bg-surface-2 hover:bg-surface-3 transition-colors"
    >
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2 mb-1">
          {item.receiptNo ? (
            <span className="text-sm font-semibold text-fg">#{item.receiptNo}</span>
          ) : (
            <span className="text-xs text-muted">#{item.localRef}</span>
          )}
          {item.status === 'voided' && <Badge color="red">VOID</Badge>}
          {isManager && item.paymentDifferenceCents !== 0 && (
            <Badge color="red" size="sm">
              Price mismatch {formatDifferenceCents(item.paymentDifferenceCents)}
            </Badge>
          )}
          <Badge color={syncBadgeColor(item.badge)} size="sm">
            {item.badge}
          </Badge>
        </div>
        <div className="text-sm text-fg">{formatTimeNairobi(item.soldAt)}</div>
        {isManager && item.cashierName && (
          <div className="text-[12px] text-muted">{item.cashierName}</div>
        )}
        {item.voidReason && <div className="text-[12px] text-danger">Void: {item.voidReason}</div>}
      </div>
      <div className="text-right">
        <div className="num font-bold text-lg text-fg">{formatKES(item.totalCents)}</div>
        <div className="text-[11px] text-muted">{item.paymentMethods.join(', ')}</div>
      </div>
    </button>
  );
}

export function SalesPage(): JSX.Element {
  const { role, profile } = useAuth();
  const isManager = role === 'owner' || role === 'manager';
  const isCashier = role === 'cashier';
  const settings = useSettings();
  const { receiptPaperWidth } = useDevicePreferences();
  const localSalesRaw = useLocalSales();
  const localSalesLoading = localSalesRaw === undefined;
  const { show } = useToast();

  const [version, setVersion] = useState(0);
  const [rangeType, setRangeType] = useState<RangeType>('today');
  const [fromDate, setFromDate] = useState(todayNairobi());
  const [toDate, setToDate] = useState(todayNairobi());
  const [cashierFilter, setCashierFilter] = useState<string | null>(null);
  const [methodFilter, setMethodFilter] = useState<PaymentMethod | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'voided'>('all');

  const [openReceipt, setOpenReceipt] = useState(false);
  const [viewing, setViewing] = useState<
    { kind: 'local'; sale: LocalSale } | { kind: 'server'; saleId: string } | null
  >(null);

  const [openVoid, setOpenVoid] = useState(false);
  const [voidTarget, setVoidTarget] = useState<{
    id: string;
    receiptNo: number | null;
    totalCents: number;
    cashierName: string | null;
  } | null>(null);

  const range = useMemo(() => {
    const today = todayNairobi();
    if (rangeType === 'today') return { from: today, to: today };
    if (rangeType === 'yesterday') return { from: addDaysNairobi(today, -1), to: today };
    if (rangeType === '7days') return { from: addDaysNairobi(today, -6), to: today };
    return { from: fromDate, to: toDate };
  }, [rangeType, fromDate, toDate]);
  const { fromIso, toIso } = nairobiRange(range.from, range.to);

  const localToday = useMemo(() => todaysLocalSales(localSalesRaw ?? []), [localSalesRaw]);

  // ---- Manager: fetch sales in range (online), cached in Dexie meta ----
  const [serverSales, setServerSales] = useState<ServerSale[]>([]);
  const [loading, setLoading] = useState(false);
  const [lastFetched, setLastFetched] = useState<string | null>(null);

  const fetchSales = useCallback(async () => {
    if (!isManager) return;
    setLoading(true);
    const key = `${SALES_CACHE_PREFIX}${range.from}:${range.to}:${cashierFilter ?? ''}:${methodFilter ?? ''}:${statusFilter}`;
    try {
      if (!navigator.onLine) {
        const cached = await getMeta<{ sales: ServerSale[]; fetchedAt: string } | null>(key, null);
        setServerSales(cached?.sales ?? []);
        setLastFetched(cached?.fetchedAt ?? null);
        return;
      }
      let q = supabase
        .from('sales')
        .select('*, cashier:cashier_id(full_name), payments(method,status,amount)')
        .gte('sold_at', fromIso)
        .lt('sold_at', toIso)
        .order('sold_at', { ascending: false });
      if (cashierFilter) q = q.eq('cashier_id', cashierFilter);
      const { data, error } = await withTimeout(q, 15_000);
      if (error) throw error;
      const rows = (data ?? []) as unknown as ServerSale[];
      await setMeta(key, { sales: rows, fetchedAt: nowIso() });
      setServerSales(rows);
      setLastFetched(nowIso());
    } catch (err) {
      const cached = await getMeta<{ sales: ServerSale[] } | null>(key, null);
      setServerSales(cached?.sales ?? []);
      show(friendlyError(err, role), 'error');
    } finally {
      setLoading(false);
    }
  }, [
    isManager,
    range.from,
    range.to,
    cashierFilter,
    methodFilter,
    statusFilter,
    fromIso,
    toIso,
    role,
    show,
  ]);

  useEffect(() => {
    void fetchSales();
  }, [fetchSales, version]);

  // ---- Cashier: fetch own server sales today, excluding ones already local ----
  const [cashierServerSales, setCashierServerSales] = useState<ServerSale[]>([]);
  useEffect(() => {
    if (!isCashier) return;
    let active = true;
    (async () => {
      if (!navigator.onLine) return;
      try {
        const { data, error } = await withTimeout(
          supabase
            .from('sales')
            .select('*, cashier:cashier_id(full_name), payments(method,status,amount)')
            .eq('cashier_id', profile?.userId ?? '')
            .gte('sold_at', fromIso)
            .lt('sold_at', toIso)
            .order('sold_at', { ascending: false }),
          15_000,
        );
        if (!active || error) return;
        const rows = (data ?? []) as unknown as ServerSale[];
        const localIds = new Set(localToday.map((s) => s.id));
        setCashierServerSales(rows.filter((r) => !localIds.has(r.id)));
      } catch {
        /* offline / transient errors are non-fatal for the cashier view */
      }
    })();
    return () => {
      active = false;
    };
  }, [isCashier, profile?.userId, fromIso, toIso, localToday]);

  const cashierItems = useMemo(
    () => mergeCashierSales(localToday, cashierServerSales),
    [localToday, cashierServerSales],
  );

  const managerItems = useMemo(() => {
    let items = serverSales.map(serverSaleToListItem);
    if (cashierFilter) items = items.filter((i) => i.cashierId === cashierFilter);
    if (methodFilter) items = items.filter((i) => i.paymentMethods.includes(methodFilter));
    if (statusFilter === 'voided') items = items.filter((i) => i.status === 'voided');
    else if (statusFilter === 'completed') items = items.filter((i) => i.status === 'completed');
    return items;
  }, [serverSales, cashierFilter, methodFilter, statusFilter]);

  const totals = useMemo(() => computeSaleTotals(managerItems), [managerItems]);

  const cashierOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of serverSales) {
      if (s.cashier_id && s.cashier?.full_name) map.set(s.cashier_id, s.cashier.full_name);
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [serverSales]);

  const canVoid = isManager && navigator.onLine && viewing?.kind === 'server';
  const ctx = {
    clubName: settings.clubName,
    footer: settings.receiptFooter,
    cashierName: profile?.fullName ?? null,
  };

  const openReceiptFor = useCallback(
    (item: SaleListItem) => {
      if (item.source === 'local') {
        const sale = localToday.find((s) => s.id === item.id);
        if (sale) {
          setViewing({ kind: 'local', sale });
          setOpenReceipt(true);
          return;
        }
      }
      setViewing({ kind: 'server', saleId: item.id });
      setOpenReceipt(true);
    },
    [localToday],
  );

  const handleVoid = useCallback(
    async (reason: string) => {
      if (!voidTarget) return;
      try {
        const { error } = await withTimeout(
          supabase.rpc('void_sale', { p_sale_id: voidTarget.id, p_reason: reason }),
          15_000,
        );
        if (error) throw error;
        show('Sale voided', 'success');
        setOpenVoid(false);
        setVoidTarget(null);
        setVersion((v) => v + 1);
        void pullAll();
      } catch (err) {
        show(friendlyError(err, role), 'error');
      }
    },
    [voidTarget, role, show],
  );

  // ---------- cashier view ----------
  if (isCashier) {
    if (localSalesLoading) return <SkeletonRows count={4} />;
    return (
      <div className="p-4 sm:p-6">
        <PageHeader title="Sales" subtitle="Today’s sales on this device" />
        {cashierItems.length === 0 ? (
          <EmptyState title="No sales today" description="Sales you make will appear here." />
        ) : (
          <div className="mt-4 space-y-2">
            {cashierItems.map((item) => (
              <SaleRow key={item.id} item={item} isManager={false} onTap={openReceiptFor} />
            ))}
          </div>
        )}
        <ReceiptViewer
          open={openReceipt}
          onClose={() => setOpenReceipt(false)}
          viewing={viewing}
          ctx={ctx}
          paperWidth={receiptPaperWidth}
          canVoid={false}
          canSeeMismatch={isManager}
          onVoid={() => {}}
        />
        <VoidConfirm
          open={openVoid}
          onClose={() => setOpenVoid(false)}
          sale={voidTarget}
          onConfirm={handleVoid}
        />
      </div>
    );
  }

  // ---------- manager/owner view ----------
  const subtitle =
    range.from === range.to
      ? formatDateNairobi(range.from)
      : `${formatDateNairobi(range.from)} – ${formatDateNairobi(range.to)}`;

  return (
    <div className="p-4 sm:p-6">
      <PageHeader title="Sales" subtitle={subtitle} />
      <div className="mt-4">
        <div className="flex gap-1 overflow-x-auto no-scrollbar pb-2 sm:pb-0">
          {RANGE_CHIPS.map(([value, label]) => (
            <Button
              key={value}
              variant={rangeType === value ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setRangeType(value)}
            >
              {label}
            </Button>
          ))}
        </div>
        {rangeType === 'custom' && (
          <div className="mt-3 flex flex-col sm:flex-row gap-3 sm:items-end">
            <label className="text-xs text-muted">From</label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm"
            />
            <label className="text-xs text-muted">To</label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm"
            />
          </div>
        )}
      </div>
      <div className="mt-4 flex flex-col sm:flex-row gap-3 sm:items-end">
        <div className="min-w-[140px]">
          <label className="text-xs text-muted block mb-1">Cashier</label>
          <select
            value={cashierFilter ?? ''}
            onChange={(e) => setCashierFilter(e.target.value || null)}
            className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
          >
            <option value="">All cashiers</option>
            {cashierOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-[120px]">
          <label className="text-xs text-muted block mb-1">Payment method</label>
          <select
            value={methodFilter ?? ''}
            onChange={(e) => setMethodFilter((e.target.value || null) as PaymentMethod | null)}
            className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
          >
            <option value="">All methods</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {METHOD_LABELS[m]}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-[120px]">
          <label className="text-xs text-muted block mb-1">Status</label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'completed' | 'voided')}
            className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
          >
            <option value="all">All</option>
            <option value="completed">Completed</option>
            <option value="voided">Voided</option>
          </select>
        </div>
      </div>
      {!navigator.onLine && lastFetched && (
        <div className="mt-3 p-3 rounded-xl border border-warning/20 bg-warning/10 text-warning">
          Offline — showing last loaded data ({timeAgo(lastFetched)}).
        </div>
      )}
      {loading ? (
        <SkeletonRows count={4} />
      ) : managerItems.length === 0 && !navigator.onLine && !lastFetched ? (
        <EmptyState
          title="You're offline"
          description="Connect to the internet to load sales history."
        />
      ) : managerItems.length === 0 ? (
        <EmptyState title="No sales" description="No sales in the selected range." />
      ) : (
        <div className="mt-4 space-y-2">
          {managerItems.map((item) => (
            <SaleRow key={item.id} item={item} isManager onTap={openReceiptFor} />
          ))}
        </div>
      )}
      <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Revenue" value={formatKES(totals.revenueCents)} />
        <StatCard label="Sales" value={String(totals.saleCount)} />
        <StatCard label="Discounts" value={formatKES(totals.discountCents)} />
        <StatCard label="Voided" value={formatKES(totals.voidedValueCents)} />
      </div>
      <ReceiptViewer
        open={openReceipt}
        onClose={() => setOpenReceipt(false)}
        viewing={viewing}
        ctx={ctx}
        paperWidth={receiptPaperWidth}
        canVoid={canVoid}
        canSeeMismatch={isManager}
        onVoid={(sale) => {
          setVoidTarget(sale);
          setOpenReceipt(false);
          setOpenVoid(true);
        }}
      />
      <VoidConfirm
        open={openVoid}
        onClose={() => {
          setOpenVoid(false);
          setVoidTarget(null);
        }}
        sale={voidTarget}
        onConfirm={handleVoid}
      />
    </div>
  );
}
