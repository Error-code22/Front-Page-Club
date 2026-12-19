/**
 * Spoilage / wastage: quantity + required reason (≥ 3 chars).
 * Manager/owner only. Calls add_stock_movement RPC with type 'spoilage'.
 * Online-only.
 */
import { useMemo, useState } from 'react';
import { Button, PageHeader, SearchBox } from '@/components';
import { useAuth } from '@/auth';
import { useProducts } from '@/db/hooks';
import { supabase } from '@/lib/supabase';
import { formatKES } from '@/lib/money';
import { parseQuantity } from '@/lib/quantity';
import { friendlyError } from '@/lib/errors';
import { db } from '@/db/dexie';

export function SpoilagePage(): JSX.Element {
  const { role } = useAuth();
  const products = useProducts();
  const [search, setSearch] = useState('');
  const [productId, setProductId] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    productName: string;
    quantity: number;
    newStock: number;
  } | null>(null);

  const filtered = useMemo(() => {
    const term = search.toLowerCase();
    return (products ?? []).filter(
      (p) =>
        p.is_active && `${p.name} ${p.sku ?? ''} ${p.barcode ?? ''}`.toLowerCase().includes(term),
    );
  }, [products, search]);

  const canWrite = role === 'owner' || role === 'manager';

  const handleSubmit = async () => {
    if (!productId) return;
    const quantity = parseQuantity(qty);
    if (quantity === null || quantity <= 0) {
      setError('Enter a valid quantity.');
      return;
    }
    if (!reason.trim() || reason.trim().length < 3) {
      setError('A reason (at least 3 characters) is required for spoilage.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const { data, error: err } = await supabase.rpc('add_stock_movement', {
        p_product_id: productId,
        p_type: 'spoilage',
        p_quantity: -Math.abs(quantity),
        p_reason: reason.trim(),
      });
      if (err) {
        setError(friendlyError(err, role));
        setSaving(false);
        return;
      }
      const product = filtered.find((p) => p.id === productId);
      const newStock = data?.quantity ?? 0;
      setLastResult({ productName: product?.name ?? '', quantity: quantity, newStock });
      await db.stockLevels.put({
        product_id: productId,
        quantity: newStock,
        updated_at: new Date().toISOString(),
      });
      setQty('');
      setReason('');
      setSaving(false);
    } catch (err) {
      setError(friendlyError(err, role));
      setSaving(false);
    }
  };

  if (!canWrite) {
    return (
      <div className="p-6">
        <PageHeader title="Spoilage" backTo="/stock" />
        <div className="bg-danger/20 border border-danger/50 rounded-xl p-6 text-center">
          <p className="text-danger">Only managers and owners can record spoilage.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader title="Spoilage / Wastage" backTo="/stock" />
      {error && (
        <div className="mt-4 bg-danger/10 border border-danger/20 rounded-lg p-3 text-danger text-sm">
          {error}
        </div>
      )}
      <div className="mt-4 max-w-lg">
        <SearchBox value={search} onChange={setSearch} placeholder="Search product…" autoFocus />
        <div className="mt-3 max-h-[400px] overflow-y-auto space-y-1">
          {filtered.length === 0 ? (
            <div className="p-3 text-center text-xs text-muted">No products</div>
          ) : (
            filtered.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setProductId(p.id);
                  setQty('');
                  setReason('');
                }}
                className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left hover:bg-surface-3 transition-colors"
              >
                <span className="text-sm text-fg truncate max-w-[200px]">{p.name}</span>
                <span className="text-xs text-muted">{formatKES(Math.round(p.price * 100))}</span>
              </button>
            ))
          )}
        </div>
        {productId && (
          <div className="mt-6 space-y-3">
            <p className="text-xs text-muted">
              Recording spoilage for{' '}
              <span className="font-semibold">
                {filtered.find((p) => p.id === productId)?.name}
              </span>
            </p>
            <input
              type="text"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              placeholder="Quantity lost"
              className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg num focus:border-brand focus:outline-none"
            />
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason (required, e.g. expired, broken, spilled)"
              rows={3}
              className="w-full min-h-[80px] pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg focus:border-brand focus:outline-none"
            />
            <p className="text-xs text-muted">Stock will decrease by this amount.</p>
            <Button onClick={handleSubmit} disabled={saving} fullWidth>
              Record spoilage
            </Button>
          </div>
        )}
        {lastResult && (
          <div className="mt-6 bg-success/10 border border-success/20 rounded-lg p-3">
            <p className="text-sm text-success-600 dark:text-success-400">
              Recorded {lastResult.quantity} × {lastResult.productName}. New stock:{' '}
              {lastResult.newStock}.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
