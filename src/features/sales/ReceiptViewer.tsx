/**
 * Receipt viewer modal for the sales history page (T8).
 * Renders a local sale (offline-capable) or a server sale fetched via get_receipt,
 * with Print / Share and (manager, online) Void entry points.
 */
import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, EmptyState, SkeletonRows, useToast } from '@/components';
import { Modal } from '@/components/Modal';
import { formatDifferenceCents } from '@/lib/paymentMismatch';
import { supabase } from '@/lib/supabase';
import { withTimeout, friendlyError } from '@/lib/errors';
import { receiptToText } from '@/features/sell/receiptText';
import {
  localSaleToReceipt,
  serverReceiptToReceipt,
  type ReceiptMappingContext,
} from '@/features/sell/receiptData';
import { Receipt } from '@/features/sell/Receipt';
import { navigatorShareText } from '@/lib/clipboard';
import type { LocalSale, ReceiptData } from '@/types/domain';
import type { ReceiptResult } from '@/types/db';

export interface ReceiptViewerProps {
  open: boolean;
  onClose: () => void;
  viewing: { kind: 'local'; sale: LocalSale } | { kind: 'server'; saleId: string } | null;
  ctx: ReceiptMappingContext;
  paperWidth: '58' | '80';
  /** Whether the Void button may be shown (manager/owner, online, not voided). */
  canVoid: boolean;
  /** Manager/owner only: show the "Price mismatch" badge when payment_difference is non-zero. */
  canSeeMismatch?: boolean;
  onVoid: (sale: {
    id: string;
    receiptNo: number | null;
    totalCents: number;
    cashierName: string | null;
  }) => void;
}

export function ReceiptViewer({
  open,
  onClose,
  viewing,
  ctx,
  paperWidth,
  canVoid,
  canSeeMismatch = false,
  onVoid,
}: ReceiptViewerProps): JSX.Element {
  const [data, setData] = useState<ReceiptData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { show } = useToast();

  const load = useCallback(async () => {
    if (!open || !viewing) {
      setData(null);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      let result: ReceiptData;
      if (viewing.kind === 'local') {
        result = localSaleToReceipt(viewing.sale, ctx);
      } else {
        const { data: raw, error } = await withTimeout(
          supabase.rpc('get_receipt', { p_sale_id: viewing.saleId }),
          15_000,
        );
        if (error) throw error;
        result = serverReceiptToReceipt(raw as unknown as ReceiptResult, ctx);
      }
      setData(result);
    } catch (err) {
      setError(friendlyError(err, 'manager'));
    } finally {
      setLoading(false);
    }
  }, [open, viewing, ctx]);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePrint = useCallback(() => window.print(), []);
  const handleShare = useCallback(async () => {
    if (!data) return;
    const text = receiptToText(data, paperWidth);
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: 'Receipt', text });
      } else {
        await navigatorShareText(text);
        show('Receipt copied to clipboard', 'success');
      }
    } catch {
      show('Could not share the receipt.', 'error');
    }
  }, [data, paperWidth, show]);

  return (
    <Modal open={open} onClose={onClose} title="Receipt" size="md">
      {loading ? (
        <SkeletonRows count={8} />
      ) : error ? (
        <EmptyState
          title="Could not load receipt"
          description={error}
          action={
            <Button onClick={onClose} variant="secondary">
              Close
            </Button>
          }
        />
      ) : data ? (
        <>
          {canSeeMismatch && (data.paymentDifferenceCents ?? 0) !== 0 && (
            <div className="mb-3">
              <Badge color="red" size="md">
                Price mismatch {formatDifferenceCents(data.paymentDifferenceCents ?? 0)}
              </Badge>
            </div>
          )}
          <Receipt data={data} paperWidth={paperWidth} showControls={false} />
          <div className="mt-4 flex flex-col sm:flex-row gap-2">
            <Button onClick={handlePrint} fullWidth>
              Print
            </Button>
            <Button variant="secondary" onClick={handleShare} fullWidth>
              Share
            </Button>
            {canVoid && data.status !== 'voided' && navigator.onLine && (
              <Button
                variant="danger"
                onClick={() =>
                  onVoid({
                    id: data.saleId,
                    receiptNo: data.receiptNo,
                    totalCents: data.totalCents,
                    cashierName: data.cashierName,
                  })
                }
                fullWidth
              >
                Void sale
              </Button>
            )}
          </div>
        </>
      ) : null}
    </Modal>
  );
}
