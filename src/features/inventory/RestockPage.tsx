/**
 * Restock: single product restock or bulk restock list.
 * Manager/owner only. Calls add_stock_movement RPC with type 'restock'.
 * Online-only.
 */
import { useMemo, useRef, useState } from 'react';
import { Button, PageHeader, SearchBox } from '@/components';
import { useAuth } from '@/auth';
import { useProducts } from '@/db/hooks';
import { supabase } from '@/lib/supabase';
import { formatKES } from '@/lib/money';
import { parseQuantity } from '@/lib/quantity';
import { friendlyError } from '@/lib/errors';
import { db } from '@/db/dexie';

interface ResultLine {
  productName: string;
  quantity: number;
  newStock: number;
}

interface BulkLine {
  key: number;
  productId: string;
  quantity: string;
  note: string;
}

export function RestockPage(): JSX.Element {
  const { role } = useAuth();
  const products = useProducts();
  const [search, setSearch] = useState('');
  const [bulk, setBulk] = useState<BulkLine[]>([]);
  const nextKey = useRef(1);
  const [singleProductId, setSingleProductId] = useState<string | null>(null);
  const [singleQty, setSingleQty] = useState('');
  const [singleNote, setSingleNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ResultLine[]>([]);
  const [bulkErrors, setBulkErrors] = useState<string[]>([]);

  const activeProducts = useMemo(() => (products ?? []).filter((p) => p.is_active), [products]);

  const filtered = useMemo(() => {
    const term = search.toLowerCase();
    return activeProducts.filter((p) =>
      `${p.name} ${p.sku ?? ''} ${p.barcode ?? ''}`.toLowerCase().includes(term),
    );
  }, [activeProducts, search]);

  const canWrite = role === 'owner' || role === 'manager';

  const handleRestockSingle = async () => {
    if (!singleProductId) return;
    const qty = parseQuantity(singleQty);
    if (qty === null || qty <= 0) {
      setError('Enter a valid quantity (whole number greater than zero).');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const { data, error: err } = await supabase.rpc('add_stock_movement', {
        p_product_id: singleProductId,
        p_type: 'restock',
        p_quantity: qty,
        p_reason: singleNote.trim() || null,
      });
      if (err) {
        setError(friendlyError(err, role));
        setSaving(false);
        return;
      }
      const product = activeProducts.find((p) => p.id === singleProductId);
      const newStock: number = data?.quantity ?? 0;
      setLastResult([{ productName: product?.name ?? '', quantity: qty, newStock }]);
      await db.stockLevels.put({
        product_id: singleProductId,
        quantity: newStock,
        updated_at: new Date().toISOString(),
      });
      setSingleQty('');
      setSingleNote('');
      setSaving(false);
    } catch (err) {
      setError(friendlyError(err, role));
      setSaving(false);
    }
  };

  const addBulkLine = () => {
    const key = nextKey.current;
    nextKey.current += 1;
    setBulk((prev) => [...prev, { key, productId: '', quantity: '', note: '' }]);
  };

  const updateBulkLine = (key: number, patch: Partial<Omit<BulkLine, 'key'>>) => {
    setBulk((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  };

  const removeBulkLine = (key: number) => {
    setBulk((prev) => prev.filter((line) => line.key !== key));
  };

  const handleRestockBulk = async () => {
    if (bulk.length === 0) {
      setBulkErrors(['Add at least one restock line.']);
      return;
    }
    const problems: string[] = [];
    const valid: Array<{ line: BulkLine; qty: number; productName: string }> = [];
    bulk.forEach((line, i) => {
      const rowNo = i + 1;
      if (!line.productId) {
        problems.push(`Line ${rowNo}: pick a product.`);
        return;
      }
      const qty = parseQuantity(line.quantity);
      if (qty === null || qty <= 0) {
        problems.push(`Line ${rowNo}: enter a quantity greater than zero.`);
        return;
      }
      const product = activeProducts.find((p) => p.id === line.productId);
      if (!product) {
        problems.push(`Line ${rowNo}: product not found.`);
        return;
      }
      valid.push({ line, qty, productName: product.name });
    });
    setBulkErrors(problems);
    if (problems.length > 0) return;

    setError(null);
    setSaving(true);
    const results: ResultLine[] = [];
    const failures: string[] = [];
    try {
      for (const { line, qty, productName } of valid) {
        const { data, error: err } = await supabase.rpc('add_stock_movement', {
          p_product_id: line.productId,
          p_type: 'restock',
          p_quantity: qty,
          p_reason: line.note.trim() || null,
        });
        if (err) {
          failures.push(`${productName}: ${friendlyError(err, role)}`);
          continue;
        }
        const newStock: number = data?.quantity ?? 0;
        await db.stockLevels.put({
          product_id: line.productId,
          quantity: newStock,
          updated_at: new Date().toISOString(),
        });
        results.push({ productName, quantity: qty, newStock });
      }
      setLastResult(results);
      setBulkErrors(failures);
      if (failures.length === 0) setBulk([]);
      setSaving(false);
    } catch (err) {
      setError(friendlyError(err, role));
      setSaving(false);
    }
  };

  if (!canWrite) {
    return (
      <div className="p-6">
        <PageHeader title="Restock" backTo="/stock" />
        <div className="bg-danger/20 border border-danger/50 rounded-xl p-6 text-center">
          <p className="text-danger">Only managers and owners can restock.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader title="Restock" backTo="/stock" />
      {error && (
        <div className="mt-4 bg-danger/10 border border-danger/20 rounded-lg p-3 text-danger text-sm">
          {error}
        </div>
      )}
      <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-surface rounded-2xl p-4 border border-border">
          <h3 className="text-sm font-semibold text-fg mb-3">Single product restock</h3>
          <SearchBox value={search} onChange={setSearch} placeholder="Search product…" />
          <div className="mt-3 max-h-[400px] overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-3 text-center text-xs text-muted">No products</div>
            ) : (
              <div className="space-y-1">
                {filtered.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSingleProductId(p.id);
                      setSingleQty('');
                      setSingleNote('');
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left transition-colors hover:bg-surface-3 ${
                      singleProductId === p.id ? 'bg-surface-3' : ''
                    }`}
                  >
                    <span className="text-sm text-fg truncate max-w-[200px]">{p.name}</span>
                    <span className="text-xs text-muted">
                      {formatKES(Math.round(p.price * 100))}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {singleProductId && (
            <div className="mt-4 space-y-3">
              <p className="text-xs text-muted">
                Restocking{' '}
                <span className="font-semibold">
                  {activeProducts.find((p) => p.id === singleProductId)?.name}
                </span>
              </p>
              <input
                type="text"
                inputMode="numeric"
                value={singleQty}
                onChange={(e) => setSingleQty(e.target.value)}
                placeholder="Quantity"
                className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg num focus:border-brand focus:outline-none"
              />
              <input
                type="text"
                value={singleNote}
                onChange={(e) => setSingleNote(e.target.value)}
                placeholder="Optional note"
                className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg focus:border-brand focus:outline-none"
              />
              <Button onClick={handleRestockSingle} disabled={saving} loading={saving} fullWidth>
                Add stock
              </Button>
            </div>
          )}
          {lastResult.length > 0 && (
            <div className="mt-4 bg-success/10 border border-success/20 rounded-lg p-3">
              <ul className="text-sm space-y-1">
                {lastResult.map((r) => (
                  <li key={r.productName}>
                    {r.productName}: +{r.quantity} → {r.newStock} in stock
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="bg-surface rounded-2xl p-4 border border-border">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-fg">Bulk restock</h3>
            <Button variant="secondary" size="sm" onClick={addBulkLine}>
              + Add line
            </Button>
          </div>
          {bulkErrors.length > 0 && (
            <div className="mb-3 bg-danger/10 border border-danger/20 rounded-lg p-3 text-danger text-xs space-y-1">
              {bulkErrors.map((msg, i) => (
                <p key={i}>{msg}</p>
              ))}
            </div>
          )}
          {bulk.length === 0 ? (
            <p className="text-xs text-muted py-4 text-center">
              No bulk lines yet. Tap “Add line” to restock several products at once.
            </p>
          ) : (
            <div className="space-y-3">
              {bulk.map((line) => (
                <div key={line.key} className="rounded-xl border border-border p-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <select
                      value={line.productId}
                      onChange={(e) => updateBulkLine(line.key, { productId: e.target.value })}
                      aria-label="Product"
                      className="flex-1 min-w-0 min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
                    >
                      <option value="">Pick a product…</option>
                      {activeProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => removeBulkLine(line.key)}
                      aria-label="Remove line"
                      className="min-h-tap min-w-tap px-2 text-danger rounded-xl hover:bg-danger/10"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={line.quantity}
                      onChange={(e) => updateBulkLine(line.key, { quantity: e.target.value })}
                      placeholder="Quantity"
                      aria-label="Quantity"
                      className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg num text-sm focus:border-brand focus:outline-none"
                    />
                    <input
                      type="text"
                      value={line.note}
                      onChange={(e) => updateBulkLine(line.key, { note: e.target.value })}
                      placeholder="Note (optional)"
                      aria-label="Note"
                      className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg text-sm focus:border-brand focus:outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4">
            <Button
              onClick={handleRestockBulk}
              disabled={saving || bulk.length === 0}
              loading={saving}
              fullWidth
            >
              Submit all
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
