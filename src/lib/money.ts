/**
 * Money helpers. ALL arithmetic happens in integer cents (1 KES = 100 cents).
 * Never use floating point for totals. DB values are numeric(12,2) and may
 * arrive as JSON numbers or strings — always convert via `toCents()` first.
 */

export type MoneyInput = number | string | null | undefined;

/** Parse a decimal string/number into integer cents, rounding half-up at 2 dp. */
export function toCents(value: MoneyInput): number {
  if (value === null || value === undefined) return 0;
  let raw: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0;
    // toFixed(6) avoids binary artefacts like 19.999999999999996
    raw = value.toFixed(6);
  } else {
    raw = value.trim().replace(/,/g, '').replace(/\s/g, '');
  }
  if (raw === '') return 0;

  let sign = 1;
  if (raw.startsWith('-')) {
    sign = -1;
    raw = raw.slice(1);
  } else if (raw.startsWith('+')) {
    raw = raw.slice(1);
  }
  if (!/^\d*(\.\d*)?$/.test(raw) || raw === '' || raw === '.') return 0;

  const dot = raw.indexOf('.');
  const intRaw = dot === -1 ? raw : raw.slice(0, dot);
  const fracRaw = dot === -1 ? '' : raw.slice(dot + 1);
  const intPart = intRaw === '' ? 0 : Number.parseInt(intRaw, 10);
  const frac = fracRaw.padEnd(3, '0');
  let cents = intPart * 100 + Number.parseInt(frac.slice(0, 2), 10);
  if (Number.parseInt(frac[2] ?? '0', 10) >= 5) cents += 1;
  return sign * cents;
}

/** Convert integer cents back to a decimal amount (KES) for payloads / DB writes. */
export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

const KES_WHOLE = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 0 });
const KES_DECIMAL = new Intl.NumberFormat('en-KE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export interface FormatKesOptions {
  /** Include the "KSh" prefix (default true). */
  symbol?: boolean;
}

/** Format integer cents as Kenyan shillings: `KSh 1,250` or `KSh 1,250.50`. */
export function formatKES(cents: number, opts: FormatKesOptions = {}): string {
  const safe = Math.round(Number.isFinite(cents) ? cents : 0);
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const whole = KES_WHOLE.format(Math.floor(abs / 100));
  const frac = abs % 100;
  const amount = frac === 0 ? whole : KES_DECIMAL.format(abs / 100);
  const prefix = opts.symbol === false ? '' : 'KSh ';
  return `${negative ? '-' : ''}${prefix}${amount}`;
}

/** Format integer cents with thousands separators and always 2 decimals, no symbol. */
export function formatCentsPlain(cents: number): string {
  const safe = Math.round(Number.isFinite(cents) ? cents : 0);
  return KES_DECIMAL.format(safe / 100);
}

/** Sum integer cents safely. */
export function sumCents(values: readonly number[]): number {
  let total = 0;
  for (const v of values) total += Math.round(Number.isFinite(v) ? v : 0);
  return total;
}

/** Line total in cents: unit price × quantity. */
export function lineTotalCents(unitPriceCents: number, quantity: number): number {
  return Math.round(unitPriceCents) * Math.round(quantity);
}

/** Cart subtotal in cents from lines that carry `unitPriceCents` and `quantity`. */
export function computeSubtotalCents(
  lines: readonly { unitPriceCents: number; quantity: number }[],
): number {
  let total = 0;
  for (const line of lines) total += lineTotalCents(line.unitPriceCents, line.quantity);
  return total;
}

/** Clamp a discount to [0, subtotal]. */
export function computeDiscountCents(subtotalCents: number, discountCents: number): number {
  const sub = Math.max(0, Math.round(subtotalCents));
  const disc = Math.round(Number.isFinite(discountCents) ? discountCents : 0);
  return Math.min(Math.max(0, disc), sub);
}

/** Total in cents = subtotal − clamped discount. */
export function computeTotalCents(subtotalCents: number, discountCents: number): number {
  const sub = Math.max(0, Math.round(subtotalCents));
  return Math.max(0, sub - computeDiscountCents(sub, discountCents));
}

/** Sum of payment amounts (cents). */
export function paymentsTotalCents(payments: readonly { amountCents: number }[]): number {
  let total = 0;
  for (const p of payments) total += Math.max(0, Math.round(p.amountCents));
  return total;
}

/** Amount still to be covered by payments (never negative). */
export function remainderCents(
  totalCents: number,
  payments: readonly { amountCents: number }[],
): number {
  return Math.max(0, Math.round(totalCents) - paymentsTotalCents(payments));
}

/** Change due for cash: max(0, tendered − total). */
export function changeDueCents(totalCents: number, tenderedCents: number): number {
  return Math.max(0, Math.round(tenderedCents) - Math.round(totalCents));
}

/**
 * Parse free-form text from an amount field / number pad into cents.
 * Accepts digits with at most one decimal point and up to 2 decimals.
 * Returns null for empty or invalid input.
 */
export function parseAmountToCents(input: string): number | null {
  const cleaned = input.trim().replace(/,/g, '');
  if (cleaned === '') return null;
  if (!/^\d*(\.\d{0,2})?$/.test(cleaned) || cleaned === '.') return null;
  return toCents(cleaned);
}

/** Format cents for an editable amount input: 125050 → "1250.50", 120000 → "1200". */
export function centsToInput(cents: number): string {
  const safe = Math.round(cents);
  const whole = Math.trunc(safe / 100);
  const frac = Math.abs(safe % 100);
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, '0')}`;
}
