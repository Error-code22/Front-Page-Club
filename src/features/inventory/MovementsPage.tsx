/**
 * Movement history per product (online, manager+).
 * Table from stock_movements: type, qty, reason, who, when.
 */
import { useCallback, useEffect, useState } from 'react';
import { Badge, EmptyState, PageHeader } from '@/components';
import { useAuth } from '@/auth';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import type { ProductRow } from '@/types/db';

export interface MovementsPageProps {
  productId: string;
}

export function MovementsPage({ productId }: MovementsPageProps): JSX.Element {
  const { role } = useAuth();
  const [movements, setMovements] = useState<
    Array<{
      id: string;
      movement_type: string;
      quantity: number;
      reason: string | null;
      created_at: string;
      created_by: string | null;
    }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [product, setProduct] = useState<ProductRow | null>(null);

  const canRead = role === 'owner' || role === 'manager';

  const load = useCallback(async () => {
    if (!canRead) return;
    setLoading(true);
    try {
      const { data, error: err } = await supabase
        .from('stock_movements')
        .select('*')
        .eq('product_id', productId)
        .order('created_at', { ascending: false })
        .limit(200);
      if (err) {
        setError(friendlyError(err, role));
        setLoading(false);
        return;
      }
      setMovements(
        (data ?? []).map((m) => ({
          id: m.id,
          movement_type: m.movement_type,
          quantity: m.quantity,
          reason: m.reason,
          created_at: m.created_at,
          created_by: m.created_by,
        })),
      );
      const { data: p } = await supabase.from('products').select('*').eq('id', productId).single();
      if (p) setProduct(p as ProductRow);
    } catch (err) {
      setError(friendlyError(err, role));
    } finally {
      setLoading(false);
    }
  }, [productId, role, canRead]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!canRead) {
    return (
      <div className="p-6">
        <PageHeader title="Movement history" backTo="/stock" />
        <div className="bg-danger/20 border border-danger/50 rounded-xl p-6 text-center">
          <p className="text-danger">Only managers and owners can view movement history.</p>
        </div>
      </div>
    );
  }

  const typeLabel = (t: string) => {
    switch (t) {
      case 'opening':
        return 'Opening stock';
      case 'restock':
        return 'Restock';
      case 'sale':
        return 'Sale';
      case 'sale_void':
        return 'Sale void';
      case 'spoilage':
        return 'Spoilage';
      case 'adjustment':
        return 'Adjustment';
      default:
        return t;
    }
  };
  const typeColor = (t: string) => {
    switch (t) {
      case 'opening':
      case 'restock':
      case 'sale_void':
        return 'green';
      case 'sale':
      case 'spoilage':
        return 'red';
      case 'adjustment':
        return 'amber';
      default:
        return 'gray';
    }
  };

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title="Movement history"
        backTo="/stock"
        subtitle={product ? `Stock movements for ${product.name}` : undefined}
      />
      {error && (
        <div className="mt-4 bg-danger/10 border border-danger/20 rounded-lg p-3 text-danger text-sm">
          {error}
        </div>
      )}
      {loading && (
        <div className="mt-8 flex flex-col items-center justify-center gap-2">
          <p className="text-sm text-muted">Loading…</p>
        </div>
      )}
      {!loading && movements.length === 0 && (
        <div className="mt-8">
          <EmptyState
            title="No movements"
            description="No stock movements recorded for this product yet."
          />
        </div>
      )}
      {!loading && movements.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10">
                <th className="text-xs text-muted pb-3">Date</th>
                <th className="text-xs text-muted pb-3">Type</th>
                <th className="text-xs text-muted pb-3 text-right">Qty</th>
                <th className="text-xs text-muted pb-3">Reason</th>
                <th className="text-xs text-muted pb-3">By</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m) => (
                <tr key={m.id} className="border-b border-white/10">
                  <td className="py-3 text-sm text-muted">
                    {new Date(m.created_at).toLocaleString('en-KE', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                      timeZone: 'Africa/Nairobi',
                    })}
                  </td>
                  <td className="py-3">
                    <Badge color={typeColor(m.movement_type)} size="sm">
                      {typeLabel(m.movement_type)}
                    </Badge>
                  </td>
                  <td className="py-3 text-right num">
                    {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                  </td>
                  <td className="py-3 text-sm">{m.reason ?? '—'}</td>
                  <td className="py-3 text-sm text-muted">{m.created_by ?? 'system'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
