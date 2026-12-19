/**
 * Void confirmation modal (T8).
 * Requires a reason (>= 3 chars) and an explicit "I understand this cannot be undone"
 * checkbox before the danger confirm button is enabled.
 */
import { useCallback, useState } from 'react';
import { Button } from '@/components';
import { Modal } from '@/components/Modal';
import { formatKES } from '@/lib/money';

export interface VoidConfirmProps {
  open: boolean;
  onClose: () => void;
  sale: {
    id: string;
    receiptNo: number | null;
    totalCents: number;
    cashierName: string | null;
  } | null;
  onConfirm: (reason: string) => void | Promise<void>;
}

export function VoidConfirm({ open, onClose, sale, onConfirm }: VoidConfirmProps): JSX.Element {
  const [reason, setReason] = useState('');
  const [explicit, setExplicit] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleConfirm = useCallback(async () => {
    if (reason.length < 3 || !explicit || submitting) return;
    setSubmitting(true);
    try {
      await Promise.resolve(onConfirm(reason));
    } finally {
      setSubmitting(false);
    }
  }, [reason, explicit, submitting, onConfirm]);

  return (
    <Modal open={open} onClose={onClose} title="Void sale" size="md">
      {sale && (
        <>
          <p className="text-sm text-muted mb-4">
            Void receipt <span className="text-fg">#{sale.receiptNo ?? '—'}</span>
            {' (' + formatKES(sale.totalCents) + ')'}?
          </p>
          <div className="mb-4">
            <label className="block text-xs text-muted mb-1">Reason (required)</label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
              placeholder="e.g. Customer changed their mind"
            />
            {reason.length > 0 && reason.length < 3 && (
              <p className="mt-1 text-xs text-danger">Reason must be at least 3 characters.</p>
            )}
          </div>
          <div
            className="mb-4 flex items-start gap-2 cursor-pointer select-none"
            onClick={() => setExplicit(!explicit)}
          >
            <input
              type="checkbox"
              checked={explicit}
              onChange={() => setExplicit(!explicit)}
              className="mt-1 h-4 w-4 accent-brand disabled:opacity-60"
              disabled={submitting}
            />
            <label className="text-sm text-fg">I understand this cannot be undone.</label>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={handleConfirm}
              disabled={submitting || reason.length < 3 || !explicit}
              loading={submitting}
              fullWidth
            >
              Void sale
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
