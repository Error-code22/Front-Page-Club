/**
 * Shifts (cash-up).
 * - Any signed-in staff can open their own shift (opening float) and close it
 *   (counted cash first — the expected amount is never shown before submit).
 * - Open/close go through the sync outbox, so they work offline and sync when
 *   back online. The close result (expected / counted / variance) is stored in
 *   Dexie meta by the sync engine and shown once synced.
 * - Manager/owner see all shifts across staff with variances and notes.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, EmptyState, PageHeader, useToast } from '@/components';
import { useAuth } from '@/auth';
import { useMetaValue, useOpenShift } from '@/db/hooks';
import { closeShiftResultKey, getMeta, setMeta } from '@/db/meta';
import { supabase } from '@/lib/supabase';
import { friendlyError, withTimeout } from '@/lib/errors';
import { formatKES, parseAmountToCents } from '@/lib/money';
import { formatDateTimeNairobi } from '@/lib/time';
import { enqueueCloseShift, enqueueOpenShift } from '@/sync';
import { varianceView, formatMoney } from './shiftHelpers';
import type { ShiftRow } from '@/types/db';
import type { CloseShiftResultMeta } from '@/types/domain';

const SHIFTS_CACHE_KEY = 'shifts_cache';

export function ShiftsPage(): JSX.Element {
  const { role } = useAuth();
  const { show } = useToast();
  const canSeeAll = role === 'owner' || role === 'manager';

  const openShift = useOpenShift();
  const [openForm, setOpenForm] = useState(false);
  const [openingFloat, setOpeningFloat] = useState('0');
  const [countedCash, setCountedCash] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastClosedShiftId, setLastClosedShiftId] = useState<string | null>(null);

  const [allShifts, setAllShifts] = useState<ShiftRow[] | null>(null);
  const [shiftsLoading, setShiftsLoading] = useState(false);
  const [shiftsError, setShiftsError] = useState<string | null>(null);

  // Close result arrives in Dexie meta once the sync engine processes it.
  const resultKey = lastClosedShiftId ? closeShiftResultKey(lastClosedShiftId) : '';
  const result = useMetaValue<CloseShiftResultMeta | null>(resultKey);

  // ---------- open shift ----------
  const handleOpenShift = async (): Promise<void> => {
    const cents = parseAmountToCents(openingFloat);
    if (cents === null || cents < 0) {
      show('Enter a valid opening float.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await enqueueOpenShift(cents);
      setOpenForm(false);
      setOpeningFloat('0');
      setSubmitting(false);
      show(
        `Shift opened (opening float ${formatKES(cents)}). It will sync when you’re back online.`,
        'success',
      );
    } catch (err) {
      setSubmitting(false);
      show(friendlyError(err, role), 'error');
    }
  };

  // ---------- close shift ----------
  const handleCloseShift = async (): Promise<void> => {
    if (!openShift) return;
    const cents = parseAmountToCents(countedCash);
    if (cents === null || cents < 0) {
      show('Enter a valid counted cash amount.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await enqueueCloseShift(openShift.id, cents, notes.trim() || null);
      setLastClosedShiftId(openShift.id);
      setCountedCash('');
      setNotes('');
      setSubmitting(false);
      show(
        'Shift closed. Counted cash is being compared with server sales — check below once synced.',
        'info',
      );
    } catch (err) {
      setSubmitting(false);
      show(friendlyError(err, role), 'error');
    }
  };

  // ---------- all shifts (manager/owner) ----------
  const loadShifts = useCallback(async (): Promise<void> => {
    setShiftsLoading(true);
    setShiftsError(null);
    try {
      // Show cached list immediately (works offline).
      const cached = await getMeta<ShiftRow[] | null>(SHIFTS_CACHE_KEY, null);
      setAllShifts(cached ?? []);

      if (!navigator.onLine) return;

      const { data, error: err } = await withTimeout(
        supabase
          .from('shifts')
          .select('*, opened_by:opened_by(full_name, role)')
          .order('opened_at', { ascending: false })
          .limit(100),
        15_000,
      );
      if (err) throw err;
      const rows = (data ?? []) as ShiftRow[];
      setAllShifts(rows);
      await setMeta(SHIFTS_CACHE_KEY, rows);
    } catch (err) {
      setShiftsError(friendlyError(err, role));
      const cached = await getMeta<ShiftRow[] | null>(SHIFTS_CACHE_KEY, null);
      if (cached) setAllShifts(cached);
    } finally {
      setShiftsLoading(false);
    }
  }, [role]);

  useEffect(() => {
    void loadShifts();
  }, [loadShifts]);

  const handleToggleOpen = (): void => {
    if (openForm) setOpenForm(false);
    else if (!openShift) setOpenForm(true);
  };

  const shiftStatus = (s: ShiftRow): { label: string; color: BadgePropsColor } => {
    if (s.closed_at) return { label: 'Closed', color: 'gray' };
    return { label: 'Open', color: 'green' };
  };

  type BadgePropsColor = 'gray' | 'green' | 'amber' | 'red' | 'blue' | 'purple' | 'brand';

  const openedByName = (s: ShiftRow): string => {
    const ob = (s as unknown as { opened_by?: { full_name?: string | null } }).opened_by;
    return ob && typeof ob === 'object' && 'full_name' in ob ? (ob.full_name ?? 'Staff') : 'Staff';
  };

  return (
    <div className="p-4 sm:p-6">
      <PageHeader title="Shifts" subtitle="Open and close your till (cash-up)" />

      {/* Your current shift */}
      <section className="mt-6 rounded-2xl border border-border bg-surface p-5 sm:p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-fg">Your shift</h3>
          {!openShift && (
            <Button onClick={handleToggleOpen} disabled={submitting} loading={submitting} size="sm">
              Open shift
            </Button>
          )}
        </div>

        {openShift ? (
          <>
            <p className="text-sm text-muted mb-3">
              Opened{' '}
              <span className="font-semibold text-fg">
                {formatDateTimeNairobi(openShift.openedAt)}
              </span>{' '}
              with opening float{' '}
              <span className="num font-semibold text-fg">
                {formatKES(openShift.openingFloatCents)}
              </span>
              .
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleCloseShift();
              }}
              className="space-y-3"
            >
              <div className="space-y-1">
                <label className="block text-xs text-muted">
                  Counted cash <span className="text-danger">*</span>
                </label>
                <span className="text-xs text-muted">
                  Enter the cash you counted. The expected amount and variance are shown only after
                  you submit.
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={countedCash}
                  onChange={(e) => setCountedCash(e.target.value)}
                  placeholder="0.00"
                  className="min-h-tap w-full num text-lg font-bold text-fg pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 focus:border-brand focus:outline-none"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs text-muted">Notes (optional)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. till count"
                  className="min-h-tap w-full pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
                />
              </div>
              <Button
                type="submit"
                disabled={submitting || countedCash.trim() === ''}
                loading={submitting}
                fullWidth
              >
                Close shift
              </Button>
            </form>

            {result && (
              <div className="mt-4 rounded-xl border border-success/20 bg-success/10 p-4">
                <h4 className="text-xs font-semibold text-success-600 dark:text-success-400 mb-2">
                  Close result (synced)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                  <div>
                    <span className="block text-xs text-muted">Expected cash</span>
                    <span className="num font-semibold text-fg">
                      {formatMoney(result.expectedCents)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted">Counted cash</span>
                    <span className="num font-semibold text-fg">
                      {formatMoney(result.countedCents)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted">Variance</span>
                    <span
                      className={`num font-semibold text-${varianceView(result.varianceCents).color}-600 dark:text-${varianceView(result.varianceCents).color}-400`}
                    >
                      {result.varianceCents >= 0 ? '+' : ''}
                      {formatKES(result.varianceCents)}
                    </span>
                  </div>
                </div>
              </div>
            )}
            {!result && lastClosedShiftId && (
              <p className="mt-3 text-xs text-muted">
                Awaiting sync — variance will appear once this device is back online.
              </p>
            )}
          </>
        ) : (
          <>
            <p className="text-sm text-muted mb-3">
              No open shift. Open one before taking the first sale (unless require-open-shift is
              off).
            </p>
            {openForm && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleOpenShift();
                }}
                className="space-y-3"
              >
                <div className="space-y-1">
                  <label className="block text-xs text-muted">
                    Opening float <span className="text-danger">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={openingFloat}
                    onChange={(e) => setOpeningFloat(e.target.value)}
                    placeholder="0.00"
                    className="min-h-tap w-full num text-lg font-bold text-fg pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 focus:border-brand focus:outline-none"
                    required
                  />
                </div>
                <Button type="submit" disabled={submitting} loading={submitting} fullWidth>
                  Open shift
                </Button>
              </form>
            )}
          </>
        )}
      </section>

      {/* All shifts (manager/owner) */}
      {canSeeAll && (
        <section className="mt-6 rounded-2xl border border-border bg-surface p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-fg">All shifts</h3>
            <Link to="/more" className="text-xs text-brand underline">
              Done
            </Link>
          </div>
          {shiftsLoading && (
            <div className="h-24 flex items-center justify-center text-muted">Loading…</div>
          )}
          {shiftsError && (
            <div className="rounded-lg border border-danger/20 bg-danger/10 p-3 text-danger text-sm">
              {shiftsError}
            </div>
          )}
          {!shiftsLoading && (!allShifts || allShifts.length === 0) && !shiftsError && (
            <EmptyState title="No shifts" description="No shifts have been opened yet." />
          )}
          {!shiftsLoading && allShifts && allShifts.length > 0 && (
            <>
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
                      <th className="text-xs text-muted pb-3">Status</th>
                      {canSeeAll && <th className="text-xs text-muted pb-3">Notes</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {allShifts.map((s) => {
                      const status = shiftStatus(s);
                      const v = varianceView(s.variance ?? 0);
                      return (
                        <tr key={s.id} className="border-b border-white/10">
                          <td className="py-3 text-muted">{formatDateTimeNairobi(s.opened_at)}</td>
                          <td className="py-3 text-muted">{openedByName(s)}</td>
                          <td className="py-3 text-right num text-muted">
                            {formatMoney(s.opening_float)}
                          </td>
                          <td className="py-3 text-right num text-muted">
                            {formatMoney(s.expected_cash)}
                          </td>
                          <td className="py-3 text-right num text-muted">
                            {formatMoney(s.counted_cash)}
                          </td>
                          <td
                            className={`py-3 text-right num font-semibold text-${v.color}-600 dark:text-${v.color}-400`}
                          >
                            {s.variance != null && s.variance >= 0 ? '+' : ''}
                            {formatKES(s.variance ?? 0)}
                          </td>
                          <td className="py-3">
                            <Badge color={status.color} size="sm">
                              {status.label}
                            </Badge>
                          </td>
                          {canSeeAll && (
                            <td className="py-3 text-muted truncate max-w-[160px]">
                              {s.notes ?? '—'}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-muted">
                Cached for offline viewing. Open/close goes through the sync queue.
              </p>
            </>
          )}
        </section>
      )}
    </div>
  );
}
