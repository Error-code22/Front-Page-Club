/**
 * Plain-text receipt generator. Used for sharing a sale via WhatsApp/Web Share
 * API and as a fallback when the printer receipt is unavailable.
 * Fixed-width output: 32 columns for 58 mm paper, 42 for 80 mm.
 * All amounts are integer cents formatted with 2 decimals (no currency symbol
 * on lines, so columns stay aligned); the header shows the currency once.
 */
import type { PaperWidth, ReceiptData, ReceiptLine, ReceiptPayment } from '@/types/domain';
import { formatCentsPlain } from '@/lib/money';

const RECEIPT_COLUMNS: Record<PaperWidth, number> = { '58': 32, '80': 42 };
const DASH_LINE = (width: number) => '-'.repeat(width);
const STAR_LINE = (width: number) => '='.repeat(width);

function center(text: string, width: number): string {
  if (text.length >= width) return text.slice(0, width);
  const pad = width - text.length;
  return ' '.repeat(Math.floor(pad / 2)) + text + ' '.repeat(Math.ceil(pad / 2));
}

function right(text: string, width: number): string {
  return text.length >= width ? text.slice(-width) : ' '.repeat(width - text.length) + text;
}

function amountText(cents: number, width: number): string {
  return right(formatCentsPlain(cents), width);
}

function lineItemText(line: ReceiptLine, width: number): string[] {
  const nameMax = width - 10; // leave room for qty + amount
  const lines: string[] = [];
  const name = line.name.slice(0, nameMax);
  lines.push(`${name} x${line.quantity}`);
  const price = amountText(line.unitPriceCents, width - 10);
  const total = amountText(line.lineTotalCents, 8);
  lines.push(`${price}  ${total}`);
  return lines;
}

function paymentText(payment: ReceiptPayment, width: number): string {
  const label =
    payment.method === 'cash'
      ? 'Cash'
      : payment.method === 'mpesa'
        ? 'M-Pesa'
        : payment.method === 'card'
          ? 'Card'
          : 'Tab';
  const ref = payment.reference ? ` (${payment.reference})` : '';
  const status = payment.status && payment.status !== 'confirmed' ? ` [${payment.status}]` : '';
  return `${label}${ref}${status}  ${amountText(payment.amountCents, width - label.length - ref.length - status.length - 2)}`;
}

/** Build a fixed-width text receipt. */
export function receiptToText(data: ReceiptData, paperWidth: PaperWidth = '58'): string {
  const width = RECEIPT_COLUMNS[paperWidth];
  const lines: string[] = [];
  lines.push(STAR_LINE(width));
  lines.push(center(data.clubName.toUpperCase(), width));
  lines.push(center(data.footer, width));
  lines.push(STAR_LINE(width));
  lines.push(`Ref: ${data.localRef ?? data.receiptNo?.toString() ?? '—'}`);
  lines.push(
    new Date(data.soldAt).toLocaleString('en-KE', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'Africa/Nairobi',
    }),
  );
  if (data.cashierName) lines.push(`Cashier: ${data.cashierName}`);
  if (data.status === 'voided') lines.push(`VOIDED: ${data.voidReason ?? ''}`.trimEnd());
  lines.push(DASH_LINE(width));
  for (const line of data.lines) {
    for (const part of lineItemText(line, width)) lines.push(part);
  }
  lines.push(DASH_LINE(width));
  lines.push(`Subtotal  ${amountText(data.subtotalCents, 10)}`);
  if (data.discountCents > 0) lines.push(`Discount  ${amountText(-data.discountCents, 10)}`);
  lines.push(`Total     ${amountText(data.totalCents, 10)}`);
  for (const payment of data.payments) lines.push(paymentText(payment, width));
  if (data.changeCents > 0) lines.push(`Change    ${amountText(data.changeCents, 10)}`);
  lines.push(DASH_LINE(width));
  lines.push(center(data.footer, width));
  lines.push('');
  return lines.join('\n');
}
