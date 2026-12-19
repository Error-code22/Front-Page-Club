import { memo, useCallback } from 'react';
import { formatKES } from '@/lib/money';
import { Badge } from '@/components';
import type { ProductRow } from '@/types/db';

export interface ProductTileProps {
  product: ProductRow;
  availableQty: number;
  trackStock: boolean;
  lowStockThreshold: number;
  onAdd: (productId: string) => void;
  favourite: boolean;
  onToggleFavourite: (id: string) => void;
}

export const ProductTile = memo(function ProductTile({
  product,
  availableQty,
  trackStock,
  lowStockThreshold,
  onAdd,
  favourite,
  onToggleFavourite,
}: ProductTileProps): JSX.Element {
  let status: 'ok' | 'low' | 'out' | 'untracked' = 'untracked';
  if (trackStock) {
    if (availableQty <= 0) status = 'out';
    else if (availableQty <= lowStockThreshold) status = 'low';
    else status = 'ok';
  }

  const badge =
    status === 'ok'
      ? `In stock (${availableQty})`
      : status === 'low'
        ? `Low: ${availableQty}`
        : status === 'out'
          ? 'Out of stock'
          : 'Untracked';

  const badgeColor: 'green' | 'amber' | 'red' | 'gray' =
    status === 'ok' ? 'green' : status === 'low' ? 'amber' : status === 'out' ? 'red' : 'gray';

  const handleClick = useCallback(() => onAdd(product.id), [onAdd, product.id]);
  const handleFavourite = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation();
      onToggleFavourite(product.id);
    },
    [onToggleFavourite, product.id],
  );

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={handleClick}
      onKeyDown={(event) => {
        if (event.key === 'Enter') handleClick();
      }}
      className={`
        flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-surface-2 text-fg
        active:bg-surface-3 transition-colors focus:outline-none focus-2 focus-2-ring focus-2-ring-brand
        group min-h-[104px]
      `}
    >
      {product.image_url && (
        <img
          src={product.image_url}
          alt={product.name}
          loading="lazy"
          onError={(event) => {
            event.currentTarget.style.display = 'none';
          }}
          className="h-24 w-full shrink-0 object-cover bg-surface-3"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 flex-1 break-words font-semibold leading-snug text-base group-hover:text-brand transition-colors">
            {product.name}
          </h3>
          <button
            type="button"
            onClick={handleFavourite}
            aria-label={favourite ? 'Remove from favourites' : 'Add to favourites'}
            className={`
              flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-base transition-colors active:scale-95
              ${favourite ? 'bg-amber/20 text-amber-600 dark:text-amber-400' : 'bg-surface-3 text-muted'}
            `}
          >
            {favourite ? '★' : '☆'}
          </button>
        </div>
        <div className="flex flex-wrap items-end gap-1">
          <span className="num whitespace-nowrap text-xl font-bold">
            {formatKES(Math.round(product.price * 100))}
          </span>
          <span className="text-xs text-muted">{product.unit}</span>
        </div>
        <div className="mt-auto">
          <Badge color={badgeColor} size="md">
            {badge}
          </Badge>
        </div>
        {product.barcode && (
          <span className="truncate text-[11px] text-muted">{product.barcode}</span>
        )}
      </div>
    </article>
  );
});

ProductTile.displayName = 'ProductTile';
