/**
 * Cart sheet: lines editor, customer, split payments and the charge action.
 * Reads/writes the shared cart store and delegates sale creation to the
 * caller via `onCharge` (which enqueues the sale through the outbox).
 */
import { useState } from 'react';
import { Sheet } from '@/components';
import { Button, useToast } from '@/components';
import { useAuth } from '@/auth';
import { useOpenShift, useAvailableStock } from '@/db/hooks';
import {
  useCartStore,
  setQuantity,
  removeLine,
  setCustomer,
  setDiscount,
  setPayments,
} from './cartStore';
import { enqueueAddCustomer } from '@/sync';
import { CartLineItem } from './CartLineItem';
import { QuantityPadSheet } from './QuantityPadSheet';
import { PaymentSheet } from './PaymentSheet';
import { formatKES } from '@/lib/money';
import { friendlyError } from '@/lib/errors';
import type { CreateSaleInput } from '@/types/domain';

export interface CartSheetProps {
  open: boolean;
  onClose: () => void;
  onCharge: (input: CreateSaleInput) => void;
}

export function CartSheet({ open, onClose, onCharge }: CartSheetProps): JSX.Element | null {
  const snap = useCartStore();
  const { cart, totals } = snap;
  const { role } = useAuth();
  const openShift = useOpenShift();
  const available = useAvailableStock();
  const { show, error } = useToast();

  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');

  if (!open) return null;

  const validCharge =
    cart.lines.length > 0 &&
    totals.paymentsTotalCents === totals.totalCents &&
    cart.payments.every((p) => p.amountCents > 0) &&
    !(cart.payments.some((p) => p.method === 'tab') && !cart.customerId);

  const handleCharge = async () => {
    if (!validCharge) return;
    const input: CreateSaleInput = {
      lines: cart.lines,
      discountCents: role === 'owner' || role === 'manager' ? cart.discountCents : 0,
      payments: cart.payments.map((p) => ({
        method: p.method,
        amountCents: p.amountCents,
        tenderedCents: p.tenderedCents,
        reference: p.reference,
        mpesaPhone: p.mpesaPhone,
      })),
      customerId: cart.customerId,
      customerName: cart.customerName,
      shiftId: openShift?.id ?? null,
      notes: cart.notes || undefined,
      cashierRole: role ?? 'cashier',
    };
    try {
      await onCharge(input);
    } catch (err) {
      error(friendlyError(err, role));
    }
  };

  const handleAddCustomer = async () => {
    const name = newCustomerName.trim();
    if (!name) return;
    try {
      const row = await enqueueAddCustomer(name, newCustomerPhone.trim() || null);
      setCustomer(row.id, row.name);
      setNewCustomerName('');
      setNewCustomerPhone('');
    } catch {
      show('Could not add the customer.', 'error');
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Cart" size="lg" fullHeight>
      {cart.lines.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 text-muted">
          Tap products to add them to the cart
        </div>
      ) : (
        <div className="space-y-3">
          {cart.lines.map((line) => {
            const editing = editingLineId === line.productId;
            return (
              <div key={line.productId} className="animate-fade-in">
                <CartLineItem
                  line={line}
                  availableQty={available[line.productId] ?? 0}
                  onQuantityChange={(id: string, qty: number) => setQuantity(id, qty)}
                  onRemove={(id: string) => removeLine(id)}
                  onEditQuantity={() => setEditingLineId(line.productId)}
                />
                {editing && (
                  <QuantityPadSheet
                    open
                    onClose={() => setEditingLineId(null)}
                    quantity={line.quantity}
                    onSet={(qty: number) => {
                      setQuantity(line.productId, qty);
                      setEditingLineId(null);
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="space-y-3">
        <PaymentSheet
          payments={cart.payments}
          onChangePayments={setPayments}
          customerId={cart.customerId}
          customerName={cart.customerName}
          onSetCustomer={setCustomer}
          totalCents={totals.totalCents}
          cashierRole={role ?? 'cashier'}
          discountCents={cart.discountCents}
          discountNote={cart.discountNote}
          onDiscountChange={(cents, note) => setDiscount(cents, note)}
        />

        {cart.customerId && (
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted">Customer</span>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-fg truncate max-w-[200px]">
                {cart.customerName}
              </span>
              <Button variant="ghost" size="sm" onClick={() => setCustomer(null, null)}>
                Change
              </Button>
            </div>
          </div>
        )}

        {!cart.customerId && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Customer name (for tab)"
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
            <Button className="col-span-2" onClick={handleAddCustomer}>
              Add customer
            </Button>
          </div>
        )}

        <div className="border-t border-white/10 pt-4 flex justify-end gap-2">
          <span className="text-xs text-muted ml-4 flex items-center">
            {formatKES(totals.totalCents)} total
          </span>
          <Button variant="secondary" onClick={onClose} disabled={cart.lines.length > 0}>
            Close
          </Button>
          <Button onClick={handleCharge} disabled={!validCharge} fullWidth>
            Charge
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
