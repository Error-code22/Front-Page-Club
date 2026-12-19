import { useCallback, useState } from 'react';
import { Button } from './Button';
import { Modal } from './Modal';

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  requireExplicit?: boolean;
  requireTypedText?: string;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  requireExplicit = false,
  requireTypedText,
}: ConfirmDialogProps): JSX.Element | null {
  const [typedText, setTypedText] = useState('');
  const [explicit, setExplicit] = useState(false);
  const [busy, setBusy] = useState(false);

  const canConfirm = useCallback(() => {
    if (requireTypedText && typedText !== requireTypedText) return false;
    if (requireExplicit && !explicit) return false;
    return !busy;
  }, [requireTypedText, typedText, requireExplicit, explicit, busy]);

  const handleConfirm = async () => {
    if (!canConfirm()) return;
    setBusy(true);
    try {
      await Promise.resolve(onConfirm());
    } finally {
      setBusy(false);
      if (!requireTypedText) setTypedText('');
      if (!requireExplicit) setExplicit(false);
    }
  };

  const resetState = useCallback(() => {
    setTypedText('');
    setExplicit(false);
    setBusy(false);
  }, []);

  if (!open) return null;

  return (
    <Modal
      open={open}
      onClose={() => {
        resetState();
        onClose();
      }}
      title={title}
      footer={
        <div className="flex gap-2">
          <Button variant={destructive ? 'ghost' : 'secondary'} onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? 'danger' : 'primary'}
            onClick={handleConfirm}
            disabled={!canConfirm() || busy}
            loading={busy}
            fullWidth
          >
            {confirmLabel}
          </Button>
        </div>
      }
    >
      {description && <p className="text-sm text-muted mb-4">{description}</p>}
      {requireTypedText && (
        <div className="mb-4">
          <label className="block text-xs text-muted mb-1">
            Type "{requireTypedText}" to confirm
          </label>
          <input
            type="text"
            value={typedText}
            onChange={(e) => setTypedText(e.target.value)}
            className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
            disabled={busy}
          />
          {typedText !== '' && typedText !== requireTypedText && (
            <p className="mt-1 text-xs text-danger">Text does not match.</p>
          )}
        </div>
      )}
      {requireExplicit && (
        <div
          className="mb-4 flex items-start gap-2 cursor-pointer"
          onClick={() => setExplicit(!explicit)}
        >
          <input
            type="checkbox"
            checked={explicit}
            onChange={() => setExplicit(!explicit)}
            className="mt-1 h-4 w-4 accent-brand"
            disabled={busy}
          />
          <label className="text-sm text-fg select-none">I understand this cannot be undone.</label>
        </div>
      )}
    </Modal>
  );
}
