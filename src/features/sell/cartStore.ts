/**
 * Shopping cart store for the POS sell screen.
 *
 * The cart lives in a module-level store (React 18, no new dependencies) and
 * survives navigation while the app is mounted. Held carts are persisted in
 * Dexie `meta` under `held_carts` so they survive a reload.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { db } from '@/db/dexie';
import { favouriteProductsKey, heldCartsKey, getMeta, setMeta } from '@/db/meta';
import {
  computeSubtotalCents,
  computeTotalCents,
  computeDiscountCents,
  paymentsTotalCents,
  sumCents,
} from '@/lib/money';
import type { CartLine, CartState, HeldCart, PaymentDraft } from '@/types/domain';
import { EMPTY_CART } from '@/types/domain';

const MAX_HELD_CARTS = 5;

export interface CartTotals {
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  paymentsTotalCents: number;
  remainderCents: number;
  changeCents: number;
  itemCount: number;
}

export interface CartStoreSnapshot {
  cart: CartState;
  held: HeldCart[];
  totals: CartTotals;
}

let held: HeldCart[] = [];
let heldLoaded = false;

async function loadHeld(): Promise<void> {
  if (heldLoaded) return;
  heldLoaded = true;
  const row = await getMeta<unknown>(heldCartsKey(), []);
  if (Array.isArray(row)) held = row as HeldCart[];
}

function saveHeld(): void {
  void setMeta(heldCartsKey(), held);
}

function computeTotals(cart: CartState): CartTotals {
  const subtotal = computeSubtotalCents(cart.lines);
  const discount = computeDiscountCents(subtotal, cart.discountCents);
  const total = computeTotalCents(subtotal, cart.discountCents);
  const paymentsTotal = paymentsTotalCents(cart.payments);
  let change = 0;
  for (const p of cart.payments) {
    if (p.method === 'cash' && p.tenderedCents != null) {
      change += Math.max(0, p.tenderedCents - p.amountCents);
    }
  }
  return {
    subtotalCents: subtotal,
    discountCents: discount,
    totalCents: total,
    paymentsTotalCents: paymentsTotal,
    remainderCents: Math.max(0, total - paymentsTotal),
    changeCents: change,
    itemCount: sumCents(cart.lines.map((l) => l.quantity)),
  };
}

let snap: CartStoreSnapshot = {
  cart: { ...EMPTY_CART },
  held: [],
  totals: computeTotals({ ...EMPTY_CART }),
};
const listeners = new Set<() => void>();
function emit(): void {
  for (const fn of Array.from(listeners)) fn();
}

function cloneCart(cart: CartState): CartState {
  return { ...cart, lines: [...cart.lines], payments: [...cart.payments] };
}

function persistCart(cart: CartState): void {
  snap = { ...snap, cart: cloneCart(cart), totals: computeTotals(cart) };
  emit();
}

function persistHeld(next: HeldCart[]): void {
  held = next;
  saveHeld();
  snap = { ...snap, held };
  emit();
}

/** Public API ------------------------------------------------------------- */

export function addProduct(line: Omit<CartLine, 'quantity'> & { quantity?: number }): void {
  const cart = cloneCart(snap.cart);
  const existing = cart.lines.find((l) => l.productId === line.productId);
  const qty = Math.min(999, Math.max(1, line.quantity ?? 1));
  if (existing) {
    existing.quantity = Math.min(999, existing.quantity + qty);
  } else {
    cart.lines.push({ ...line, quantity: qty });
  }
  persistCart(cart);
}

export function setQuantity(productId: string, quantity: number): void {
  const qty = Math.min(999, Math.max(0, Math.floor(quantity)));
  const cart = cloneCart(snap.cart);
  const line = cart.lines.find((l) => l.productId === productId);
  if (!line) return;
  if (qty <= 0) cart.lines = cart.lines.filter((l) => l.productId !== productId);
  else line.quantity = qty;
  persistCart(cart);
}

export function removeLine(productId: string): void {
  const cart = cloneCart(snap.cart);
  cart.lines = cart.lines.filter((l) => l.productId !== productId);
  persistCart(cart);
}

export function setCustomer(customerId: string | null, customerName: string | null): void {
  const cart = cloneCart(snap.cart);
  cart.customerId = customerId;
  cart.customerName = customerName;
  persistCart(cart);
}

export function setNotes(notes: string): void {
  const cart = cloneCart(snap.cart);
  cart.notes = notes.trim() || '';
  persistCart(cart);
}

export function setDiscount(discountCents: number, note: string): void {
  const cart = cloneCart(snap.cart);
  cart.discountCents = Math.max(0, Math.floor(discountCents));
  cart.discountNote = note.trim();
  persistCart(cart);
}

export function setPayments(payments: PaymentDraft[]): void {
  const cart = cloneCart(snap.cart);
  cart.payments = payments.filter((p) => p.amountCents > 0);
  persistCart(cart);
}

export function addPayment(payment: PaymentDraft): void {
  if (payment.amountCents <= 0) return;
  const cart = { ...snap.cart, payments: [...snap.cart.payments, payment] };
  persistCart(cart);
}

export function removePayment(index: number): void {
  const cart = cloneCart(snap.cart);
  cart.payments.splice(index, 1);
  persistCart(cart);
}

export function clearCart(): void {
  persistCart(cloneCart(EMPTY_CART));
}

export function parkCart(label: string): string | null {
  if (snap.cart.lines.length === 0) return null;
  const cart = cloneCart(snap.cart);
  const heldItem: HeldCart = {
    id: crypto.randomUUID?.() ?? String(Date.now()),
    label: label.trim() || `Cart ${held.length + 1}`,
    cart,
    createdAt: new Date().toISOString(),
  };
  const next = [heldItem, ...held].slice(0, MAX_HELD_CARTS);
  persistHeld(next);
  clearCart();
  return heldItem.id;
}

export function loadHeldCart(id: string): boolean {
  const found = held.find((h) => h.id === id);
  if (!found) return false;
  persistCart(cloneCart(found.cart));
  persistHeld(held.filter((h) => h.id !== id));
  return true;
}

export function removeHeldCart(id: string): void {
  persistHeld(held.filter((h) => h.id !== id));
}

/** True when the cart has lines or there are held carts (used by the shell to
 *  block a forced reload / logout with unsaved work). */
export function hasUnfinishedCart(): boolean {
  return snap.cart.lines.length > 0 || held.length > 0;
}

/** Snapshot without React (for tests and non-React consumers). */
export function getCartSnapshot(): CartStoreSnapshot {
  return snap;
}

/** Resets all in-memory cart state (useful between tests). */
export function resetStoreForTests(): void {
  held = [];
  heldLoaded = false;
  persistCart({ ...EMPTY_CART });
  void saveHeld();
}

/** React hook. Components re-render when the cart or held carts change. */
export function useCartStore(): CartStoreSnapshot {
  const snapshot = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => snap,
    () => snap,
  );
  useEffect(() => {
    void loadHeld();
  }, []);
  return snapshot;
}

/** Toggle a product in the locally stored favourites list. */
export async function toggleFavourite(productId: string): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const row = await db.meta.get(favouriteProductsKey());
    const favs: string[] = Array.isArray(row?.value) ? row.value : [];
    const next = favs.includes(productId)
      ? favs.filter((id) => id !== productId)
      : [...favs, productId];
    await db.meta.put({ key: favouriteProductsKey(), value: next });
  });
}

/** Pure cart helpers (testable without React). */
export function cartTotals(cart: CartState): CartTotals {
  return computeTotals(cart);
}

export function isCartEmpty(cart: CartState): boolean {
  return cart.lines.length === 0;
}
