/**
 * Customer detail: contact info, tab balance, unpaid/credit sales, tab payment
 * history, and "settle tab" (record a tab payment). Cashiers can add customers
 * and record tab payments offline via `enqueueRecordTabPayment`. Manager/owner
 * can edit/deactivate and view tab history.
 */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, EmptyState, Modal, PageHeader, Sheet, useToast } from '@/components';
import { useAuth } from '@/auth';
import { useCustomers } from '@/db/hooks';
import { supabase } from '@/lib/supabase';
import { CustomerEditSheet } from './CustomerEditSheet';
import { friendlyError, withTimeout } from '@/lib/errors';
import { formatKES, toCents } from '@/lib/money';
import { parseAmountToCents } from '@/lib/money';
import { formatDateTimeNairobi } from '@/lib/time';
import { enqueueRecordTabPayment } from '@/sync';
import { z } from 'zod';
import type { PaymentRow } from '@/types/db';

const settleSchema = z.object({
  amount: z.string().min(1, 'Amount is required.'),
  method: z.enum(['cash', 'mpesa', 'card']),
  reference: z.string().optional(),
});

type SettleForm = z.infer<typeof settleSchema>;

const SETTLE_METHODS: ReadonlyArray<{ id: 'cash' | 'mpesa' | 'card'; label: string }> = [
  { id: 'cash', label: 'Cash' },
  { id: 'mpesa', label: 'M-Pesa' },
  { id: 'card', label: 'Card' },
];

interface CustomerDetailPageProps {
  customerId: string;
}

export function CustomerDetailPage({ customerId }: CustomerDetailPageProps): JSX.Element {
  const { role } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const customersRaw = useCustomers();
  const customer = (customersRaw ?? []).find((c) => c.id === customerId);

  const [balances, setBalances] = useState<{ balanceCents: number } | null>(null);
  const [balanceError, setBalanceError] = useState<string | null>(null);

  const [tabPayments, setTabPayments] = useState<PaymentRow[]>([]);
  const [loadingTabPayments, setLoadingTabPayments] = useState(false);

  const [openSettle, setOpenSettle] = useState(false);
  const [openEdit, setOpenEdit] = useState(false);
  const [openConfirmDeactivate, setOpenConfirmDeactivate] = useState(false);
  const [settleForm, setSettleForm] = useState<SettleForm>({
    amount: '',
    method: 'cash',
    reference: '',
  });
  const [settleError, setSettleError] = useState<string | null>(null);
  const [settling, setSettling] = useState(false);

  // ---------- balance ----------
  const loadBalance = useCallback(async () => {
    setBalanceError(null);
    try {
      const { data, error } = await withTimeout(supabase.rpc('get_customer_balances'), 15_000);
      if (error) throw error;
      const rows = (data ?? []) as Array<{ customer_id: string; balance: number }>;
      const row = rows.find((r) => r.customer_id === customerId);
      setBalances(row ? { balanceCents: toCents(row.balance) } : null);
    } catch (err) {
      setBalanceError(friendlyError(err, role));
      setBalances(null);
    }
  }, [customerId, role]);

  useEffect(() => {
    if (customer) void loadBalance();
  }, [customer, loadBalance]);

  // ---------- tab payment history ----------
  const loadTabPayments = useCallback(async () => {
    setLoadingTabPayments(true);
    try {
      const { data, error } = await withTimeout(
        supabase
          .from('payments')
          .select('id, method, amount, status, reference, mpesa_phone, created_by, created_at')
          .eq('customer_id', customerId)
          .eq('kind', 'tab_settlement')
          .order('created_at', { ascending: false }),
        15_000,
      );
      if (error) throw error;
      setTabPayments((data ?? []) as PaymentRow[]);
    } catch (err) {
      toast.error(friendlyError(err, role));
    } finally {
      setLoadingTabPayments(false);
    }
  }, [customerId, role, toast]);

  useEffect(() => {
    if (customer && (role === 'owner' || role === 'manager')) {
      void loadTabPayments();
    } else {
      setTabPayments([]);
    }
  }, [customer, role, loadTabPayments]);

  const balanceCents = balances?.balanceCents ?? 0;
  const canSettle = balanceCents > 0;
  const canEditOrDeactivate = role === 'owner' || role === 'manager';

  // ---------- settle tab ----------
  const handleSettleChange = (field: 'amount' | 'method' | 'reference', value: string) => {
    setSettleForm((prev) => ({ ...prev, [field]: value }));
    setSettleError(null);
  };

  const handleSettleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSettleError(null);
    const parsed = settleSchema.safeParse(settleForm);
    if (!parsed.success) {
      setSettleError(parsed.error.issues[0]?.message ?? 'Invalid amount.');
      return;
    }
    const { amount, method, reference } = parsed.data;
    const amountCents = parseAmountToCents(amount);
    if (amountCents === null || amountCents <= 0) {
      setSettleError('Enter a valid amount greater than zero.');
      return;
    }
    if (amountCents > balanceCents) {
      setSettleError(`Amount cannot exceed the balance of ${formatKES(balanceCents)}.`);
      return;
    }
    setSettling(true);
    try {
      await enqueueRecordTabPayment({
        customerId,
        amountCents,
        method,
        reference: reference || null,
      });
      setSettleForm({ amount: '', method: 'cash', reference: '' });
      setOpenSettle(false);
      toast.success(
        `Tab payment of ${formatKES(amountCents)} recorded.` +
          (typeof navigator !== 'undefined' && !navigator.onLine
            ? ' It will sync when you’re back online.'
            : ''),
      );
    } catch (err) {
      setSettleError(friendlyError(err, role));
    } finally {
      setSettling(false);
    }
  };

  // ---------- deactivate ----------
  const handleDeactivate = async () => {
    if (!canEditOrDeactivate) return;
    if (!navigator.onLine) {
      toast.error("You're offline — this needs internet.");
      return;
    }
    try {
      const { error: err } = await supabase
        .from('customers')
        .update({ is_active: false })
        .eq('id', customerId);
      if (err) throw err;
      toast.success('Customer deactivated.');
      navigate('/customers');
    } catch (err) {
      toast.error(friendlyError(err, role));
    }
  };

  const activeBadge = customer?.is_active ? (
    <Badge color="green" size="sm">
      Active
    </Badge>
  ) : (
    <Badge color="gray" size="sm">
      Inactive
    </Badge>
  );

  const balanceLabel =
    balanceCents > 0 ? 'Outstanding tab' : balanceCents < 0 ? 'Credit' : 'Cleared';
  const balanceColor = balanceCents > 0 ? 'amber' : balanceCents < 0 ? 'blue' : 'green';

  return (
    <div className="p-4 sm:p-6">
      {!customer ? (
        <EmptyState title="Customer not found" description="This customer no longer exists." />
      ) : (
        <>
          <PageHeader title={customer.name} subtitle={customer.phone ?? undefined} />
          <div className="mt-4 flex flex-col sm:flex-row gap-4 sm:items-center">
            <div className="flex-1 min-w-0">
              <div className="text-xs text-muted">Phone</div>
              <div className="text-lg text-fg font-medium">
                {customer.phone ?? 'No phone on file'}
              </div>
            </div>
            <div className="flex-1 min-w-0 border-t border-white/10 sm:border-t-0 sm:border-l pt-3 sm:pt-0 sm:pl-4">
              <div className="text-xs text-muted">Status</div>
              <div className="flex items-baseline gap-2">
                {activeBadge}
                <span className="num text-lg font-semibold text-fg">{formatKES(balanceCents)}</span>
                <span className={`text-sm text-${balanceColor}-600 dark:text-${balanceColor}-400`}>
                  {balanceLabel}
                </span>
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                onClick={() => setOpenEdit(true)}
                disabled={!canEditOrDeactivate || !customer?.is_active}
              >
                Edit
              </Button>
              <Button
                variant="danger"
                onClick={() => setOpenConfirmDeactivate(true)}
                disabled={!canEditOrDeactivate || !customer?.is_active}
              >
                Deactivate
              </Button>
              <Button
                disabled={!canSettle}
                onClick={() => setOpenSettle(true)}
                className={!canSettle ? 'opacity-50 pointer-events-none' : ''}
              >
                Settle tab
              </Button>
            </div>
          </div>

          {balanceError && (
            <div className="mt-3 p-3 rounded-xl border border-amber/30 bg-amber/50 text-amber-700 dark:text-amber-300 text-sm">
              {balanceError}
            </div>
          )}

          {/* Tab payment history */}
          {canEditOrDeactivate && (
            <section className="mt-6">
              <h2 className="text-sm font-semibold text-fg mb-3">Tab payment history</h2>
              {loadingTabPayments ? (
                <div className="h-24 flex items-center justify-center text-muted">Loading…</div>
              ) : tabPayments.length === 0 ? (
                <EmptyState
                  title="No tab payments"
                  description="There are no tab settlements for this customer yet."
                />
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/10">
                      <th className="text-xs text-muted pb-3">Date</th>
                      <th className="text-xs text-muted pb-3">Method</th>
                      <th className="text-xs text-muted pb-3 text-right">Amount</th>
                      <th className="text-xs text-muted pb-3">Status</th>
                      <th className="text-xs text-muted pb-3">Reference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tabPayments.map((p) => (
                      <tr key={p.id} className="border-b border-white/10">
                        <td className="py-3 text-muted">{formatDateTimeNairobi(p.created_at)}</td>
                        <td className="py-3 text-muted capitalize">{p.method}</td>
                        <td className="py-3 text-right num text-fg">
                          {formatKES(toCents(p.amount))}
                        </td>
                        <td className="py-3 text-muted">{p.status}</td>
                        <td className="py-3 text-muted">{p.reference ?? p.mpesa_phone ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {/* Settle tab sheet */}
          <Sheet open={openSettle} onClose={() => setOpenSettle(false)} title="Settle tab">
            <form onSubmit={handleSettleSubmit} className="space-y-4">
              <div className="space-y-1">
                <label className="block text-xs text-muted">Amount to settle</label>
                <span className="text-xs text-muted">
                  Outstanding balance: {formatKES(balanceCents)}
                </span>
                <input
                  type="text"
                  value={settleForm.amount}
                  onChange={(e) => handleSettleChange('amount', e.target.value)}
                  placeholder="0.00"
                  className="min-h-tap w-full num text-lg font-bold text-fg pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 focus:border-brand focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs text-muted">Method</label>
                <div className="flex gap-2">
                  {SETTLE_METHODS.map((m) => (
                    <Button
                      key={m.id}
                      variant={settleForm.method === m.id ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => handleSettleChange('method', m.id)}
                    >
                      {m.label}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs text-muted">Reference (optional)</label>
                <input
                  type="text"
                  value={settleForm.reference}
                  onChange={(e) => handleSettleChange('reference', e.target.value)}
                  placeholder="e.g. MPESA code"
                  className="min-h-tap w-full pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
                />
              </div>
              {settleError && <p className="text-xs text-danger">{settleError}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  variant="secondary"
                  onClick={() => setOpenSettle(false)}
                  disabled={settling}
                >
                  Cancel
                </Button>
                <Button disabled={settling || !canSettle} type="submit">
                  Record payment
                </Button>
              </div>
            </form>
          </Sheet>

          {/* Edit customer sheet */}
          <CustomerEditSheet
            open={openEdit}
            onClose={() => setOpenEdit(false)}
            customer={customer}
            onSaved={() => {
              void loadBalance();
            }}
          />

          {/* Confirm deactivate */}
          <Modal
            open={openConfirmDeactivate}
            onClose={() => setOpenConfirmDeactivate(false)}
            title="Deactivate customer"
          >
            <p className="text-sm text-muted mb-4">
              This customer will be marked inactive. They won’t appear in the customer list, but
              their history is kept.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setOpenConfirmDeactivate(false)}>
                Cancel
              </Button>
              <Button variant="danger" onClick={handleDeactivate}>
                Deactivate
              </Button>
            </div>
          </Modal>
        </>
      )}
    </div>
  );
}
