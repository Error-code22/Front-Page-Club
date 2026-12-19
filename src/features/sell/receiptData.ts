/**
 * Map a LocalSale or a server get_receipt() result into a ReceiptData used by
 * the receipt renderer. Money comes in KES major units from the server and is
 * converted to integer cents with toCents()-safe rounding.
 */
import { toCents } from '@/lib/money';
import { paymentDifferenceCents } from '@/lib/paymentMismatch';
import type { ReceiptData, LocalSale } from '@/types/domain';
import type { ReceiptResult } from '@/types/db';

export interface ReceiptMappingContext {
  clubName: string;
  footer: string;
  cashierName?: string | null;
}

export function localSaleToReceipt(sale: LocalSale, ctx: ReceiptMappingContext): ReceiptData {
  return {
    saleId: sale.id,
    localRef: sale.localRef,
    receiptNo: sale.serverReceiptNo,
    status: 'completed',
    soldAt: sale.soldAt,
    cashierName: sale.cashierName ?? ctx.cashierName ?? null,
    clubName: ctx.clubName,
    footer: ctx.footer,
    lines: sale.lines.map((line) => ({
      name: line.name,
      quantity: line.quantity,
      unitPriceCents: line.unitPriceCents,
      lineTotalCents: line.unitPriceCents * line.quantity,
    })),
    subtotalCents: sale.localSubtotalCents,
    discountCents: sale.discountCents,
    totalCents: sale.localTotalCents,
    paymentDifferenceCents: null,
    payments: sale.payments.map((p) => ({
      method: p.method,
      amountCents: p.amountCents,
      tenderedCents: p.tenderedCents ?? null,
      status: 'confirmed',
      reference: p.reference ?? null,
    })),
    changeCents: sale.changeCents,
    voidReason: sale.failed ? (sale.syncError ?? null) : null,
    synced: sale.synced,
  };
}

export function serverReceiptToReceipt(
  result: ReceiptResult,
  ctx: ReceiptMappingContext,
): ReceiptData {
  return {
    saleId: result.id,
    localRef: null,
    receiptNo: result.receipt_no,
    status: result.status,
    soldAt: result.sold_at,
    cashierName: ctx.cashierName ?? null,
    clubName: ctx.clubName,
    footer: ctx.footer,
    lines: result.items.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      unitPriceCents: toCents(item.unit_price),
      lineTotalCents: toCents(item.line_total),
    })),
    subtotalCents: toCents(result.subtotal),
    discountCents: toCents(result.discount),
    totalCents: toCents(result.total),
    paymentDifferenceCents: paymentDifferenceCents(result.payment_difference),
    payments: result.payments.map((p) => ({
      method: p.method,
      amountCents: toCents(p.amount),
      tenderedCents: p.tendered != null ? toCents(p.tendered) : null,
      status: p.status,
      reference: p.reference ?? null,
    })),
    changeCents: 0,
    synced: true,
  };
}
