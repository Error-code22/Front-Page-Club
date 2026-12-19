import { useState, useCallback } from 'react';
import { Sheet } from '@/components';
import { NumberPad, Button } from '@/components';

export interface QuantityPadSheetProps {
  open: boolean;
  onClose: () => void;
  quantity: number;
  onSet: (quantity: number) => void;
}

export function QuantityPadSheet({
  open,
  onClose,
  quantity,
  onSet,
}: QuantityPadSheetProps): JSX.Element | null {
  const [value, setValue] = useState(String(Math.max(1, Math.floor(quantity))));
  const MAX_QTY = 999;

  const handleSet = useCallback(() => {
    const n = Number.parseInt(value, 10);
    if (!Number.isFinite(n) || n < 1) return;
    onSet(Math.min(n, MAX_QTY));
    onClose();
  }, [value, onSet, onClose]);

  return (
    <Sheet open={open} onClose={onClose} title="Set quantity">
      <div className="flex flex-col gap-4">
        <div className="flex items-end justify-between gap-2">
          <span className="text-muted">Quantity</span>
          <span className="num text-3xl font-bold">{value}</span>
        </div>
        <NumberPad value={value} onChange={setValue} allowDecimal={false} maxLength={3} />
        <div className="flex gap-2">
          {[1, 2, 5, 10, 25, 50, 100].map((q) => (
            <Button key={q} variant="ghost" size="sm" onClick={() => setValue(String(q))}>
              {q}
            </Button>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSet} disabled={Number.parseInt(value, 10) === quantity}>
            Set
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
