import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { Button, SearchBox } from '@/components';
import { useMetaValue, useProducts, useCategories, useAvailableStock } from '@/db/hooks';
import { favouriteProductsKey } from '@/db/meta';
import { ProductTile } from './ProductTile';
import { useScanner } from './useScanner';

export interface ProductGridProps {
  onAdd: (productId: string) => void;
  onToggleFavourite: (id: string) => void;
}

export function ProductGrid({ onAdd, onToggleFavourite }: ProductGridProps): JSX.Element {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>('all'); // null = All, category id, or 'favourites'
  const products = useProducts();
  const categories = useCategories();
  const available = useAvailableStock();
  const deferredSearch = useDeferredValue(search);
  const rawFavourites = useMetaValue<string[]>(favouriteProductsKey());
  const favourites = useMemo(
    () => new Set(Array.isArray(rawFavourites) ? rawFavourites : []),
    [rawFavourites],
  );

  const handleScan = useCallback(
    (barcode: string) => {
      const match = products?.find((p) => p.barcode === barcode);
      if (match) onAdd(match.id);
    },
    [products, onAdd],
  );

  useScanner(handleScan);

  const filtered = useMemo(() => {
    const term = (deferredSearch ?? '').trim().toLowerCase();
    return (products ?? []).filter((p) => {
      if (selected === 'favourites' && !favourites.has(p.id)) return false;
      if (selected && selected !== 'all' && selected !== 'favourites' && p.category_id !== selected)
        return false;
      if (!p.is_active) return false;
      if (term) {
        const haystack = `${p.name} ${p.sku ?? ''} ${p.barcode ?? ''}`.toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      return true;
    });
  }, [products, deferredSearch, selected, favourites]);

  const chips = useMemo(
    () => [
      { id: 'all', label: 'All' },
      ...(categories ?? []).map((c) => ({ id: c.id, label: c.name })),
      { id: 'favourites', label: `Favourites (${favourites.size})` },
    ],
    [categories, favourites.size],
  );

  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder="Search name, SKU or barcode… scan to add"
          autoFocus
        />
        <div className="flex gap-1 overflow-x-auto no-scrollbar pb-1">
          {chips.map((chip) => {
            const active = selected === chip.id;
            return (
              <Button
                key={chip.id}
                variant={active ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setSelected(active ? 'all' : chip.id)}
              >
                {chip.label}
              </Button>
            );
          })}
        </div>
      </div>
      <div className="grid min-w-0 grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
        {filtered.length === 0 ? (
          <div className="col-span-full flex flex-col items-center justify-center py-10 text-muted">
            No products found
          </div>
        ) : (
          filtered.map((product) => {
            const qty = available[product.id] ?? 0;
            return (
              <ProductTile
                key={product.id}
                product={product}
                availableQty={qty}
                onAdd={onAdd}
                trackStock={product.track_stock}
                lowStockThreshold={product.low_stock_threshold}
                favourite={favourites.has(product.id)}
                onToggleFavourite={onToggleFavourite}
              />
            );
          })
        )}
      </div>
    </section>
  );
}
