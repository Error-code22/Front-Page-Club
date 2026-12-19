import { memo, useCallback } from 'react';
import { Badge, IconButton } from '@/components';
import { formatKES } from '@/lib/money';
import type { CartLine } from '@/types/domain';

export interface CartLineItemProps {
  line: CartLine;
  onQuantityChange: (productId: string, quantity: number) => void;
  onRemove: (productId: string) => void;
  onEditQuantity: (line: CartLine) => void;
  availableQty?: number;
}

export const CartLineItem = memo(function CartLineItem({
  line,
  onQuantityChange,
  onRemove,
  onEditQuantity,
  availableQty,
}: CartLineItemProps): JSX.Element {
  const stockBadge = line.trackStock
    ? availableQty === undefined
      ? '—'
      : availableQty <= 0
        ? 'Out'
        : availableQty <= 5
          ? 'Low'
          : 'Ok'
    : '—';
  const stockColor = line.trackStock
    ? availableQty === undefined
      ? 'gray'
      : availableQty <= 0
        ? 'red'
        : availableQty <= 5
          ? 'amber'
          : 'green'
    : 'gray';

  const handleDec = useCallback(
    () => onQuantityChange(line.productId, line.quantity - 1),
    [line.productId, line.quantity, onQuantityChange],
  );
  const handleInc = useCallback(
    () => onQuantityChange(line.productId, line.quantity + 1),
    [line.productId, line.quantity, onQuantityChange],
  );

  return (
    <div className="flex items-center gap-3 border-b border-white/10 py-3 last:border-0">
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-1">
          <span className="font-semibold text-fg truncate">{line.name}</span>
          <Badge color={stockColor} size="sm">
            {stockBadge}
          </Badge>
        </div>
        <div className="text-sm text-muted">
          {line.unit} • {formatKES(line.unitPriceCents)} ea.
        </div>
      </div>
      <div className="flex items-center gap-2">
        <IconButton label="Decrease" variant="ghost" size="sm" icon="−" onClick={handleDec} />
        <button
          type="button"
          onClick={() => onEditQuantity(line)}
          className="min-h-tap min-w-tap rounded-xl border border-border bg-surface-3 text-fg font-semibold num text-lg active:bg-surface-2 transition-colors focus:outline-none"
        >
          {line.quantity}
        </button>
        <IconButton label="Increase" variant="ghost" size="sm" icon="+" onClick={handleInc} />
        <span className="num font-bold text-fg">
          {formatKES(line.unitPriceCents * line.quantity)}
        </span>
        <IconButton
          label="Remove"
          variant="danger"
          size="sm"
          icon="✕"
          onClick={() => onRemove(line.productId)}
        />
      </div>
    </div>
  );
});

CartLineItem.displayName = 'CartLineItem';
