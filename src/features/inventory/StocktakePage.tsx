/**
 * Stock count (stocktake): list tracked products, type counted numbers,
 * preview differences (system vs counted vs delta), submit stocktake_count
 * per changed line, summary report. Save in-progress count locally
 * (meta key stocktake_draft) so it survives a reload.
 * Manager/owner only. Online-only for submit.
 */
import { useEffect, useMemo, useState } from 'react';
import { Button, PageHeader, SearchBox } from '@/components';
import { useAuth } from '@/auth';
import { useProducts, useAvailableStock } from '@/db/hooks';
import { supabase } from '@/lib/supabase';
import { parseQuantity } from '@/lib/quantity';
import { friendlyError } from '@/lib/errors';
import { db } from '@/db/dexie';

const DRAFT_KEY = 'stocktake_draft';

interface CountLine {
  productId: string;
  name: string;
  systemQty: number;
  counted: number;
  delta: number;
}

export function StocktakePage(): JSX.Element {
  const { role } = useAuth();
  const products = useProducts();
  const available = useAvailableStock();
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ totalDelta: number; changed: number } | null>(null);

  const canWrite = role === 'owner' || role === 'manager';

  // Restore an in-progress count (survives reload / app restart).
  useEffect(() => {
    let cancelled = false;
    void db.meta.get(DRAFT_KEY).then((row) => {
      if (cancelled || !row || typeof row.value !== 'object' || row.value === null) return;
      const raw = row.value as Record<string, unknown>;
      const restored: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw)) {
        if (typeof v === 'string') restored[k] = v;
      }
      if (Object.keys(restored).length > 0) setInputs((prev) => ({ ...restored, ...prev }));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const lines = useMemo<CountLine[]>(() => {
    return (products ?? [])
      .filter((p) => p.track_stock && p.is_active)
      .map((p) => {
        const systemQty = available[p.id] ?? 0;
        const raw = inputs[p.id];
        let counted = systemQty;
        if (raw !== undefined && raw.trim() !== '') {
          const parsed = parseQuantity(raw);
          if (parsed !== null) counted = parsed;
        }
        return {
          productId: p.id,
          name: p.name,
          systemQty,
          counted,
          delta: counted - systemQty,
        };
      });
  }, [products, available, inputs]);

  const filtered = useMemo(() => {
    const term = search.toLowerCase();
    return lines.filter((c) => c.name.toLowerCase().includes(term));
  }, [lines, search]);

  const changedLines = useMemo(() => lines.filter((c) => c.counted !== c.systemQty), [lines]);
  const hasChanges = changedLines.length > 0;

  const handleCountChange = (productId: string, value: string) => {
    setInputs((prev) => {
      const updated = { ...prev, [productId]: value };
      void db.meta.put({ key: DRAFT_KEY, value: updated });
      return updated;
    });
    setSummary(null);
  };

  const handleSubmit = async () => {
    if (changedLines.length === 0) {
      setError('No changes to submit.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      for (const c of changedLines) {
        const { error: err } = await supabase.rpc('stocktake_count', {
          p_product_id: c.productId,
          p_counted: c.counted,
          p_reason: 'Stock count',
        });
        if (err) {
          setError(friendlyError(err, role));
          setSubmitting(false);
          return;
        }
        await db.stockLevels.put({
          product_id: c.productId,
          quantity: c.counted,
          updated_at: new Date().toISOString(),
        });
      }
      setSummary({
        totalDelta: changedLines.reduce((s, c) => s + c.delta, 0),
        changed: changedLines.length,
      });
      setInputs({});
      await db.meta.delete(DRAFT_KEY);
      setSubmitting(false);
    } catch (err) {
      setError(friendlyError(err, role));
      setSubmitting(false);
    }
  };

  if (!canWrite) {
    return (
      <div className="p-6">
        <PageHeader title="Stock count" backTo="/stock" />
        <div className="bg-danger/20 border border-danger/50 rounded-xl p-6 text-center">
          <p className="text-danger">Only managers and owners can do a stock count.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader title="Stock count (stocktake)" backTo="/stock" />
      {error && (
        <div className="mt-4 bg-danger/10 border border-danger/20 rounded-lg p-3 text-danger text-sm">
          {error}
        </div>
      )}
      {summary && (
        <div className="mt-4 bg-success/10 border border-success/20 rounded-lg p-3">
          <p className="text-sm text-success-600 dark:text-success-400">
            Stocktake complete: {summary.changed} product(s) adjusted, total delta{' '}
            {summary.totalDelta > 0 ? '+' : ''}
            {summary.totalDelta}.
          </p>
        </div>
      )}
      <div className="mt-4">
        <SearchBox value={search} onChange={setSearch} placeholder="Search product…" />
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-white/10">
              <th className="text-xs text-muted pb-3">Product</th>
              <th className="text-xs text-muted pb-3 text-right">System qty</th>
              <th className="text-xs text-muted pb-3 text-right">Counted</th>
              <th className="text-xs text-muted pb-3 text-right">Delta</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-8 text-center text-muted">
                  No tracked products
                </td>
              </tr>
            ) : (
              filtered.map((c) => {
                const raw = inputs[c.productId];
                const invalid =
                  raw !== undefined && raw.trim() !== '' && parseQuantity(raw) === null;
                return (
                  <tr key={c.productId} className="border-b border-white/10">
                    <td className="py-3">{c.name}</td>
                    <td className="py-3 text-right num text-muted">{c.systemQty}</td>
                    <td className="py-3 text-right">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={raw ?? ''}
                        placeholder={String(c.systemQty)}
                        aria-label={`Counted quantity for ${c.name}`}
                        onChange={(e) => handleCountChange(c.productId, e.target.value)}
                        className={`w-24 min-h-tap pl-2 pr-2 py-1 rounded-lg border ${
                          invalid ? 'border-danger' : 'border-border'
                        } bg-surface-3 text-fg num text-center focus:border-brand focus:outline-none`}
                      />
                    </td>
                    <td
                      className={`py-3 text-right num font-semibold ${
                        c.delta > 0
                          ? 'text-success-600 dark:text-success-400'
                          : c.delta < 0
                            ? 'text-danger'
                            : 'text-muted'
                      }`}
                    >
                      {c.delta > 0 ? `+${c.delta}` : c.delta < 0 ? c.delta : '—'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex flex-col sm:flex-row gap-3 justify-between sm:items-center">
        <span className="text-sm text-muted">
          {filtered.length} product(s) •{' '}
          {hasChanges ? `${changedLines.length} changed` : 'no changes'}
        </span>
        <Button
          onClick={handleSubmit}
          disabled={submitting || !hasChanges}
          loading={submitting}
          fullWidth={false}
        >
          Submit count
        </Button>
      </div>
      {hasChanges && (
        <p className="mt-2 text-xs text-muted">
          Counts are saved on this device as a draft until you submit.
        </p>
      )}
    </div>
  );
}
