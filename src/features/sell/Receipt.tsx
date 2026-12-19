import { useCallback } from 'react';
import { Button } from '@/components';
import { receiptToText } from './receiptText';
import { localSaleToReceipt } from './receiptData';
import type { LocalSale } from '@/types/domain';
import type { PaperWidth, ReceiptData } from '@/types/domain';

export interface ReceiptProps {
  data: ReceiptData;
  paperWidth?: PaperWidth;
  /** Hide the print/share action buttons (SaleSuccess renders its own). */
  showControls?: boolean;
}

export function Receipt({
  data,
  paperWidth = '58',
  showControls = true,
}: ReceiptProps): JSX.Element {
  const handlePrint = useCallback(() => window.print(), []);

  return (
    <section
      className={`rounded-xl border border-border bg-surface p-4 sm:p-5 shadow-lg no-print receipt-print receipt-${paperWidth}`}
    >
      <pre className="text-[12px] sm:text-[13px] leading-none font-mono text-fg whitespace-pre break-all">
        {receiptToText(data, paperWidth)}
      </pre>
      {showControls && (
        <div className="mt-4 no-print flex gap-2">
          <Button onClick={handlePrint} fullWidth>
            Print
          </Button>
        </div>
      )}
    </section>
  );
}

export function ReceiptFromSale({
  sale,
  paperWidth = '58',
  ctx,
  showControls = false,
}: {
  sale: LocalSale;
  paperWidth?: PaperWidth;
  ctx: { clubName: string; footer: string; cashierName?: string | null };
  showControls?: boolean;
}): JSX.Element {
  return (
    <Receipt
      data={localSaleToReceipt(sale, ctx)}
      paperWidth={paperWidth}
      showControls={showControls}
    />
  );
}
