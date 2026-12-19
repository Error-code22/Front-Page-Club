/**
 * Stock list. All roles can view; cashiers get a read-only view.
 * Data comes from Dexie (products + categories + stock levels), mirroring
 * v_stock_overview so statuses match the server.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, EmptyState, PageHeader, SearchBox } from '@/components';
import { useProducts, useCategories, useAvailableStock } from '@/db/hooks';
import { formatKES } from '@/lib/money';
import { useAuth } from '@/auth';

type FilterValue = 'all' | 'low' | 'out' | 'inactive';

const FILTER_CHIPS: Array<[FilterValue, string]> = [
  ['all', 'All'],
  ['low', 'Low stock'],
  ['out', 'Out of stock'],
  ['inactive', 'Inactive'],
];

export function InventoryPage(): JSX.Element {
  const { role } = useAuth();
  const products = useProducts();
  const categories = useCategories();
  const available = useAvailableStock();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterValue>('all');
  const [sort, setSort] = useState<'name' | 'qty' | 'status'>('name');

  const rows = useMemo(() => {
    const catMap = new Map((categories ?? []).map((c) => [c.id, c.name]));
    return (products ?? [])
      .filter((p) => {
        if (filter === 'inactive' && p.is_active) return false;
        if (filter !== 'inactive' && !p.is_active) return false;
        if (search) {
          const h = `${p.name} ${p.sku ?? ''} ${p.barcode ?? ''}`.toLowerCase();
          if (!h.includes(search.toLowerCase())) return false;
        }
        const qty = available[p.id] ?? 0;
        if (filter === 'out' && !(p.track_stock && qty <= 0)) return false;
        if (filter === 'low' && !(p.track_stock && qty > 0 && qty <= p.low_stock_threshold))
          return false;
        return true;
      })
      .map((p) => {
        const qty = available[p.id] ?? 0;
        let status: 'ok' | 'low' | 'out' | 'untracked' = 'untracked';
        if (p.track_stock) {
          if (qty <= 0) status = 'out';
          else if (qty <= p.low_stock_threshold) status = 'low';
          else status = 'ok';
        }
        return {
          ...p,
          category: p.category_id ? (catMap.get(p.category_id) ?? null) : null,
          qty,
          status,
        };
      })
      .sort((a, b) => {
        if (sort === 'name') return a.name.localeCompare(b.name);
        if (sort === 'qty') return b.qty - a.qty;
        return (
          (a.status === 'out' ? 0 : a.status === 'low' ? 1 : a.status === 'untracked' ? 2 : 3) -
          (b.status === 'out' ? 0 : b.status === 'low' ? 1 : b.status === 'untracked' ? 2 : 3)
        );
      });
  }, [products, categories, available, search, filter, sort]);

  const canWrite = role === 'owner' || role === 'manager';

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title="Stock"
        actions={
          canWrite ? (
            <div className="flex flex-wrap gap-2">
              <Link
                to="/stock/restock"
                className="min-h-tap inline-flex items-center gap-2 border border-border text-fg px-3 py-2 rounded-xl font-semibold text-sm"
              >
                Restock
              </Link>
              <Link
                to="/stock/spoilage"
                className="min-h-tap inline-flex items-center gap-2 border border-border text-fg px-3 py-2 rounded-xl font-semibold text-sm"
              >
                Spoilage
              </Link>
              <Link
                to="/stock/count"
                className="min-h-tap inline-flex items-center gap-2 border border-border text-fg px-3 py-2 rounded-xl font-semibold text-sm"
              >
                Stock count
              </Link>
              <Link
                to="/stock/opening"
                className="min-h-tap inline-flex items-center gap-2 border border-border text-fg px-3 py-2 rounded-xl font-semibold text-sm"
              >
                Opening stock
              </Link>
              <Link
                to="/stock/new"
                className="min-h-tap inline-flex items-center gap-2 bg-brand text-brand-fg px-4 py-2 rounded-xl font-semibold text-sm"
              >
                Add product
              </Link>
            </div>
          ) : undefined
        }
      />
      <div className="mt-4">
        <SearchBox value={search} onChange={setSearch} placeholder="Search name, SKU or barcode" />
      </div>
      <div className="mt-4 flex flex-col sm:flex-row gap-3 sm:items-end">
        <div className="flex gap-1 overflow-x-auto no-scrollbar pb-1">
          {FILTER_CHIPS.map(([value, label]) => (
            <Button
              key={value}
              variant={filter === value ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setFilter(value)}
            >
              {label}
            </Button>
          ))}
          <div className="flex-1 min-w-0">
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as 'name' | 'qty' | 'status')}
              className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
            >
              <option value="name">Sort by name</option>
              <option value="qty">Sort by quantity</option>
              <option value="status">Sort by status</option>
            </select>
          </div>
        </div>
      </div>
      {rows.length === 0 ? (
        <EmptyState
          title="No products"
          description="There are no products to show."
          action={
            canWrite ? (
              <Link
                to="/stock/new"
                className="min-h-tap inline-flex items-center gap-2 bg-brand text-brand-fg px-4 py-2 rounded-xl font-semibold"
              >
                Add your first product
              </Link>
            ) : null
          }
        />
      ) : (
        <div className="mt-4">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10">
                <th className="text-xs text-muted pb-3">Product</th>
                <th className="text-xs text-muted pb-3">Category</th>
                <th className="text-xs text-muted pb-3 text-right">Price</th>
                <th className="text-xs text-muted pb-3 text-right">Qty</th>
                <th className="text-xs text-muted pb-3">Status</th>
                {canWrite && <th className="text-xs text-muted pb-3 text-right">Action</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const statusLabel =
                  p.status === 'ok'
                    ? 'In stock'
                    : p.status === 'low'
                      ? `Low (≤${p.low_stock_threshold})`
                      : p.status === 'out'
                        ? 'Out of stock'
                        : 'Untracked';
                return (
                  <tr key={p.id} className="border-b border-white/10">
                    <td className="py-3">
                      <div className="font-semibold text-fg">{p.name}</div>
                      {p.sku && <div className="text-[11px] text-muted">SKU {p.sku}</div>}
                    </td>
                    <td className="py-3 text-muted">{p.category ?? '—'}</td>
                    <td className="py-3 text-right num text-muted">
                      {formatKES(Math.round(p.price * 100))}
                    </td>
                    <td className="py-3 text-right">
                      <span className={p.track_stock ? 'num font-semibold' : 'num text-muted'}>
                        {p.track_stock ? String(p.qty) : '—'}
                      </span>
                    </td>
                    <td className="py-3">
                      <Badge
                        color={
                          p.status === 'ok'
                            ? 'green'
                            : p.status === 'low'
                              ? 'amber'
                              : p.status === 'out'
                                ? 'red'
                                : 'gray'
                        }
                        size="sm"
                      >
                        {statusLabel}
                      </Badge>
                    </td>
                    {canWrite && (
                      <td className="py-3 text-right">
                        <div className="flex justify-end gap-1">
                          <Link
                            to={`/stock/${p.id}/movements`}
                            className="h-10 inline-flex items-center px-2 rounded-lg text-xs text-muted hover:text-fg hover:bg-surface-2"
                          >
                            History
                          </Link>
                          <Link
                            to={`/stock/${p.id}/edit`}
                            className="h-10 inline-flex items-center px-3 rounded-lg text-sm font-semibold text-brand hover:bg-surface-2"
                          >
                            Edit
                          </Link>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
