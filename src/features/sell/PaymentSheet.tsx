/**
 * Payment section of the cart: split payments, cash tendered/change, M-Pesa
 * reference, tab customer, and manager/owner discount.
 */
import { useCallback, useState } from 'react';
import { Badge, Button, IconButton, NumberPad } from '@/components';
import { Modal } from '@/components';
import {
  formatKES,
  parseAmountToCents,
  remainderCents,
  paymentsTotalCents,
  changeDueCents,
  computeTotalCents,
  computeDiscountCents,
} from '@/lib/money';
import { enqueueAddCustomer } from '@/sync';
import type { PaymentDraft } from '@/types/domain';
import type { UserRole } from '@/types/db';

const METHODS: { id: PaymentDraft['method']; label: string }[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'mpesa', label: 'M-Pesa' },
  { id: 'card', label: 'Card' },
  { id: 'tab', label: 'Tab' },
];

export interface PaymentSheetProps {
  payments: PaymentDraft[];
  onChangePayments: (payments: PaymentDraft[]) => void;
  customerId: string | null;
  customerName: string | null;
  onSetCustomer: (id: string | null, name: string | null) => void;
  totalCents: number;
  cashierRole: UserRole;
  discountCents: number;
  discountNote: string;
  onDiscountChange: (cents: number, note: string) => void;
}

export function PaymentSheet({
  payments,
  onChangePayments,
  customerId,
  customerName,
  onSetCustomer,
  totalCents,
  cashierRole,
  discountCents,
  discountNote,
  onDiscountChange,
}: PaymentSheetProps): JSX.Element {
  const [editingAmountIndex, setEditingAmountIndex] = useState<number | null>(null);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');

  const canDiscount = cashierRole === 'owner' || cashierRole === 'manager';
  const paymentsTotal = paymentsTotalCents(payments);
  const remainder = remainderCents(totalCents, payments);
  const cashTendered = sumTendered(payments);
  const change = changeDueCents(totalCents, cashTendered);
  const payingByTab = payments.some((p) => p.method === 'tab');
  const missingTabCustomer = payingByTab && !customerId;

  const setPaymentAmount = useCallback(
    (index: number, cents: number) => {
      const next = [...payments];
      next[index] = { ...next[index], amountCents: cents };
      onChangePayments(next);
    },
    [payments, onChangePayments],
  );

  const removePayment = useCallback(
    (index: number) => {
      const next = payments.filter((_p, i) => i !== index);
      onChangePayments(next);
    },
    [payments, onChangePayments],
  );

  const addPayment = useCallback(
    (method: PaymentDraft['method']) => {
      const next = [
        ...payments,
        { method, amountCents: 0, tenderedCents: null, reference: null, mpesaPhone: null },
      ];
      onChangePayments(next);
    },
    [payments, onChangePayments],
  );

  const handleAddCustomer = async () => {
    const name = newCustomerName.trim();
    if (!name) return;
    try {
      const row = await enqueueAddCustomer(name, newCustomerPhone.trim() || null);
      onSetCustomer(row.id, row.name);
      setNewCustomerName('');
      setNewCustomerPhone('');
    } catch {
      // enqueueAddCustomer throws AppError on validation; surfaced via toast by caller? keep silent here.
    }
  };

  const valid =
    paymentsTotal === totalCents && payments.every((p) => p.amountCents > 0) && !missingTabCustomer;

  return (
    <section className="space-y-4">
      <h3 className="text-sm font-semibold text-fg">Payments</h3>
      <div className="grid gap-2">
        {payments.map((p, index) => (
          <div
            key={index}
            className="flex items-center gap-2 border border-white/10 rounded-xl p-3"
          >
            <Badge color={methodBadgeColor(p.method)} size="sm">
              {p.method === 'tab'
                ? 'Tab'
                : p.method === 'mpesa'
                  ? 'M-Pesa'
                  : p.method === 'card'
                    ? 'Card'
                    : 'Cash'}
            </Badge>
            <div className="flex-1 min-w-0">
              <div className="text-xs text-muted">Amount</div>
              <button
                type="button"
                onClick={() => setEditingAmountIndex(index)}
                className="w-full text-left num text-lg font-bold text-fg py-1"
              >
                {formatKES(p.amountCents)}
              </button>
              {p.method === 'cash' && (
                <div className="text-xs text-muted">Tendered {formatKES(p.tenderedCents ?? 0)}</div>
              )}
              {p.method === 'mpesa' && p.reference && (
                <div className="text-xs text-muted">Ref {p.reference}</div>
              )}
            </div>
            <IconButton
              label="Remove"
              variant="ghost"
              size="sm"
              icon="✕"
              onClick={() => removePayment(index)}
            />
          </div>
        ))}
        <div className="flex gap-2">
          {METHODS.map((m) => (
            <Button key={m.id} variant="ghost" size="sm" onClick={() => addPayment(m.id)}>
              {m.label}
            </Button>
          ))}
        </div>
      </div>

      {missingTabCustomer && (
        <div className="flex flex-col gap-2 border border-amber/30 bg-amber/10 rounded-xl p-3">
          <div className="text-sm text-amber-600 dark:text-amber-400 font-semibold">
            Tab sale needs a customer
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Customer name"
              value={newCustomerName}
              onChange={(e) => setNewCustomerName(e.target.value)}
              className="min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
            />
            <input
              type="text"
              placeholder="Phone"
              value={newCustomerPhone}
              onChange={(e) => setNewCustomerPhone(e.target.value)}
              className="min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
            />
          </div>
          <Button onClick={handleAddCustomer} size="sm">
            Add customer
          </Button>
        </div>
      )}

      {customerId && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted">Customer:</span>
          <span className="font-semibold text-fg truncate max-w-[200px]">{customerName}</span>
          <Button variant="ghost" size="sm" onClick={() => onSetCustomer(null, null)}>
            Change
          </Button>
        </div>
      )}

      {canDiscount && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <div className="text-xs text-muted">Discount (manager/owner)</div>
            <div className="flex items-end gap-2">
              <span className="text-xs text-muted">KSh</span>
              <input
                type="text"
                value={formatCentsPlainInput(discountCents)}
                onChange={(e) => {
                  const v = parseAmountToCents(e.target.value);
                  onDiscountChange(v ?? 0, discountNote);
                }}
                className="num text-lg font-bold text-fg py-1"
              />
            </div>
          </div>
          <div>
            <div className="text-xs text-muted">Note (required)</div>
            <input
              type="text"
              placeholder="e.g. promo"
              value={discountNote}
              onChange={(e) => onDiscountChange(discountCents, e.target.value)}
              className="min-h-tap w-full pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
            />
          </div>
        </div>
      )}

      <div className="border-t border-white/10 pt-3 flex items-baseline justify-between gap-3">
        <div className="space-y-1">
          <div className="text-xs text-muted flex justify-between">
            <span>Subtotal</span>
            <span className="text-fg">
              {formatKES(computeTotalCents(totalCents + computeDiscountCents(0, 0), 0))}
            </span>
          </div>
          <span className="text-xs text-muted">Total</span>
        </div>
        <div className="text-right">
          <span className="num text-2xl font-bold text-fg">{formatKES(totalCents)}</span>
          {cashTendered > 0 && (
            <div className="text-xs text-success">{formatKES(change)} change</div>
          )}
        </div>
      </div>

      <p className="text-xs text-muted">
        {payments.length === 0
          ? 'Add a payment method'
          : remainder > 0
            ? `Remaining: ${formatKES(remainder)}`
            : 'Amount covered'}
      </p>

      {!valid && (
        <p className="text-xs text-danger">
          {payments.length === 0
            ? 'Add at least one payment.'
            : paymentsTotal !== totalCents
              ? 'Payments must equal the total.'
              : missingTabCustomer
                ? 'Select a customer for tab.'
                : 'Check the payment details.'}
        </p>
      )}

      {editingAmountIndex != null && (
        <AmountModal
          amountCents={payments[editingAmountIndex]?.amountCents ?? 0}
          onClose={() => setEditingAmountIndex(null)}
          onChange={(cents) => setPaymentAmount(editingAmountIndex, cents)}
        />
      )}
    </section>
  );
}

function sumTendered(payments: PaymentDraft[]): number {
  let total = 0;
  for (const p of payments)
    if (p.method === 'cash' && p.tenderedCents != null) total += p.tenderedCents;
  return total;
}

function methodBadgeColor(method: PaymentDraft['method']) {
  return method === 'cash'
    ? 'green'
    : method === 'mpesa'
      ? 'amber'
      : method === 'card'
        ? 'blue'
        : 'purple';
}

function formatCentsPlainInput(cents: number): string {
  const c = Math.round(cents);
  const whole = Math.trunc(c / 100);
  const frac = Math.abs(c % 100);
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, '0')}`;
}

interface AmountModalProps {
  amountCents: number;
  onClose: () => void;
  onChange: (cents: number) => void;
}

function AmountModal({ amountCents, onClose, onChange }: AmountModalProps): JSX.Element {
  const [value, setValue] = useState(formatCentsPlainInput(amountCents));
  return (
    <Modal open={true} onClose={onClose} title="Amount">
      <div className="flex flex-col gap-4">
        <NumberPad value={value} onChange={setValue} allowDecimal={false} maxLength={6} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              onChange(parseAmountToCents(value) ?? 0);
              onClose();
            }}
          >
            Set
          </Button>
        </div>
      </div>
    </Modal>
  );
}
