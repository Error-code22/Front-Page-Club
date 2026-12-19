import { describe, expect, it, beforeEach } from 'vitest';
import {
  addProduct,
  setQuantity,
  removeLine,
  setCustomer,
  setNotes,
  setDiscount,
  setPayments,
  addPayment,
  removePayment,
  clearCart,
  parkCart,
  loadHeldCart,
  removeHeldCart,
  hasUnfinishedCart,
  getCartSnapshot,
  resetStoreForTests,
  cartTotals,
  isCartEmpty,
} from './cartStore';
import { db } from '@/db/dexie';
import { EMPTY_CART } from '@/types/domain';
import type { CartLine, CartState, PaymentDraft } from '@/types/domain';

const line = (overrides: Partial<CartLine> = {}): CartLine => ({
  productId: 'p1',
  name: 'Tusker',
  unitPriceCents: 30000,
  quantity: 1,
  unit: 'piece',
  trackStock: true,
  ...overrides,
});

const payment = (overrides: Partial<PaymentDraft> = {}): PaymentDraft => ({
  method: 'cash',
  amountCents: 30000,
  ...overrides,
});

beforeEach(async () => {
  resetStoreForTests();
  await db.transaction('rw', db.meta, async () => {
    await db.meta.clear();
  });
});

describe('cartTotals (pure)', () => {
  it('computes totals, remainder and change', () => {
    const cart: CartState = {
      lines: [
        {
          productId: 'p1',
          name: 'Tusker',
          unitPriceCents: 30000,
          quantity: 2,
          unit: 'piece',
          trackStock: true,
        },
        {
          productId: 'p2',
          name: 'Water',
          unitPriceCents: 5000,
          quantity: 1,
          unit: 'bottle',
          trackStock: false,
        },
      ],
      payments: [
        { method: 'cash', amountCents: 50000, tenderedCents: 100000 },
        { method: 'mpesa', amountCents: 15000 },
      ],
      discountCents: 2500,
      discountNote: '',
      customerId: null,
      customerName: null,
      notes: '',
    };
    const t = cartTotals(cart);
    expect(t.subtotalCents).toBe(65000);
    expect(t.discountCents).toBe(2500);
    expect(t.totalCents).toBe(62500);
    expect(t.paymentsTotalCents).toBe(65000);
    expect(t.remainderCents).toBe(0);
    expect(t.changeCents).toBe(50000);
    expect(t.itemCount).toBe(3);
  });

  it('clamps remainder at zero when overpaid', () => {
    const cart: CartState = {
      lines: [line()],
      payments: [payment({ amountCents: 50000 })],
      discountCents: 0,
      discountNote: '',
      customerId: null,
      customerName: null,
      notes: '',
    };
    expect(cartTotals(cart).remainderCents).toBe(0);
  });
});

describe('isCartEmpty', () => {
  it('reports empty and non-empty carts', () => {
    expect(isCartEmpty(EMPTY_CART)).toBe(true);
    expect(isCartEmpty({ ...EMPTY_CART, lines: [line()] })).toBe(false);
  });
});

describe('store mutations', () => {
  it('addProduct stacks quantities and caps at 999', () => {
    addProduct(line({ productId: 'p1', quantity: 2 }));
    addProduct(line({ productId: 'p1', quantity: 3 }));
    const snap = getCartSnapshot();
    expect(snap.cart.lines).toHaveLength(1);
    expect(snap.cart.lines[0]!.quantity).toBe(5);
    expect(snap.totals.subtotalCents).toBe(150000);
    for (let i = 0; i < 40; i++) addProduct(line({ productId: 'p9', quantity: 999 }));
    expect(getCartSnapshot().cart.lines.find((l) => l.productId === 'p9')?.quantity).toBe(999);
  });

  it('setQuantity updates / removes lines', () => {
    addProduct(line({ productId: 'p1' }));
    addProduct(
      line({
        productId: 'p2',
        name: 'Water',
        unitPriceCents: 5000,
        quantity: 1,
        unit: 'bottle',
        trackStock: false,
      }),
    );
    setQuantity('p1', 4);
    expect(getCartSnapshot().cart.lines.find((l) => l.productId === 'p1')?.quantity).toBe(4);
    setQuantity('p2', 0);
    expect(getCartSnapshot().cart.lines).toHaveLength(1);
  });

  it('removeLine deletes a line', () => {
    addProduct(line({ productId: 'p1' }));
    addProduct(
      line({
        productId: 'p2',
        name: 'Water',
        unitPriceCents: 5000,
        quantity: 1,
        unit: 'bottle',
        trackStock: false,
      }),
    );
    removeLine('p1');
    expect(getCartSnapshot().cart.lines).toHaveLength(1);
    expect(getCartSnapshot().cart.lines[0]!.productId).toBe('p2');
  });

  it('setCustomer / setNotes / setDiscount', () => {
    setCustomer('c1', 'Jane');
    setNotes('please bag');
    setDiscount(5000, 'promo');
    const snap = getCartSnapshot();
    expect(snap.cart.customerId).toBe('c1');
    expect(snap.cart.customerName).toBe('Jane');
    expect(snap.cart.notes).toBe('please bag');
    expect(snap.cart.discountCents).toBe(5000);
    expect(snap.cart.discountNote).toBe('promo');
  });

  it('payments: add / remove / replace', () => {
    setPayments([payment({ amountCents: 30000 })]);
    addPayment(payment({ method: 'mpesa', amountCents: 20000, reference: 'MP123' }));
    let snap = getCartSnapshot();
    expect(snap.totals.paymentsTotalCents).toBe(50000);
    expect(snap.totals.remainderCents).toBe(0);
    removePayment(0);
    snap = getCartSnapshot();
    expect(snap.totals.paymentsTotalCents).toBe(20000);
  });

  it('clearCart resets everything', () => {
    addProduct(line());
    setCustomer('c1', 'Jane');
    clearCart();
    const snap = getCartSnapshot();
    expect(snap.cart.lines).toHaveLength(0);
    expect(snap.cart.customerId).toBeNull();
    expect(hasUnfinishedCart()).toBe(false);
  });

  it('parkCart holds up to 5 carts; load and remove', async () => {
    addProduct(line({ productId: 'p1', quantity: 2 }));
    const id = parkCart('Table 4');
    expect(id).toBeTruthy();
    expect(hasUnfinishedCart()).toBe(true); // a held cart counts as unfinished work
    expect(getCartSnapshot().held).toHaveLength(1);
    expect(getCartSnapshot().cart.lines).toHaveLength(0);

    // Second held cart
    addProduct(
      line({
        productId: 'p2',
        name: 'Water',
        unitPriceCents: 5000,
        quantity: 1,
        unit: 'bottle',
        trackStock: false,
      }),
    );
    const id2 = parkCart('Table 5');
    expect(getCartSnapshot().held).toHaveLength(2);

    expect(loadHeldCart(id!)).toBe(true);
    expect(getCartSnapshot().cart.lines).toHaveLength(1);
    expect(getCartSnapshot().cart.lines[0]!.quantity).toBe(2);
    expect(getCartSnapshot().held).toHaveLength(1);

    if (id2) removeHeldCart(id2);
    expect(getCartSnapshot().held).toHaveLength(0);
    expect(loadHeldCart(id2 ?? '')).toBe(false);
  });

  it('parking an empty cart returns null and stores nothing', () => {
    expect(parkCart('empty')).toBeNull();
    expect(getCartSnapshot().held).toHaveLength(0);
  });
});
