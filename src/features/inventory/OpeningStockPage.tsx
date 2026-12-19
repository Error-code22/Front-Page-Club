/**
 * Opening stock wizard: paste CSV or upload .csv file (client-side parse),
 * columns: name,category,price,cost,opening_qty,threshold,barcode,unit,sku
 * (only name, price, opening_qty required). Preview + per-row validation.
 * Creates categories (reuse by name), products, product_costs, and opening
 * stock movements. Manager/owner only. Online-only.
 */
import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, PageHeader } from '@/components';
import { useAuth } from '@/auth';
import { supabase } from '@/lib/supabase';
import { formatKES } from '@/lib/money';
import { friendlyError } from '@/lib/errors';
import { db } from '@/db/dexie';
import { OPENING_CSV_TEMPLATE, parseOpeningCsv, type ParsedOpeningRow } from './openingCsv';
import type { ProductRow } from '@/types/db';

export function OpeningStockPage(): JSX.Element {
  const { role } = useAuth();
  const [csvText, setCsvText] = useState('');
  const [parsed, setParsed] = useState<ParsedOpeningRow[]>([]);
  const [stage, setStage] = useState<'paste' | 'preview' | 'done'>('paste');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ created: number; movements: number } | null>(null);

  const canWrite = role === 'owner' || role === 'manager';

  const handlePaste = useCallback(() => {
    setError(null);
    setParsed(parseOpeningCsv(csvText));
    setStage('preview');
  }, [csvText]);

  const handleFile = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = (e.target?.result as string) ?? '';
      setCsvText(text);
      setParsed(parseOpeningCsv(text));
      setStage('preview');
      setError(null);
    };
    reader.readAsText(file);
  }, []);

  const handleSubmit = async () => {
    const validRows = parsed.filter((r) => r.valid);
    if (validRows.length === 0) {
      setError('No valid rows to import.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      // Reuse categories by name, creating the missing ones once.
      const { data: existingCats } = await supabase.from('categories').select('id, name');
      const catByName = new Map<string, string>();
      for (const c of existingCats ?? []) catByName.set(c.name, c.id);

      let created = 0;
      let movements = 0;

      for (const row of validRows) {
        let categoryId: string | undefined;
        const categoryName = row.category || 'Uncategorised';
        categoryId = catByName.get(categoryName);
        if (!categoryId) {
          const { data: createdCat, error: catErr } = await supabase
            .from('categories')
            .insert({ name: categoryName })
            .select('id')
            .single();
          if (catErr) {
            setError(friendlyError(catErr, role));
            setSaving(false);
            return;
          }
          categoryId = createdCat!.id as string;
          catByName.set(categoryName, categoryId);
        }

        const { data: product, error: prodErr } = await supabase
          .from('products')
          .insert({
            name: row.name,
            category_id: categoryId,
            unit: row.unit || 'piece',
            price: row.priceCents! / 100,
            barcode: row.barcode || null,
            sku: row.sku || null,
            track_stock: true,
            low_stock_threshold: row.thresholdQty ?? 5,
            is_active: true,
          })
          .select('*')
          .single();
        if (prodErr) {
          setError(friendlyError(prodErr, role));
          setSaving(false);
          return;
        }

        const prod = product as ProductRow;
        created += 1;

        if (row.costCents != null) {
          await supabase
            .from('product_costs')
            .upsert({ product_id: prod.id, cost_price: row.costCents / 100 });
        }

        if ((row.openingQty ?? 0) > 0) {
          const { error: moveErr } = await supabase.rpc('add_stock_movement', {
            p_product_id: prod.id,
            p_type: 'opening',
            p_quantity: row.openingQty,
            p_reason: 'Opening stock (CSV import)',
          });
          if (moveErr) {
            setError(friendlyError(moveErr, role));
            setSaving(false);
            return;
          }
          movements += 1;
        }

        // Mirror into the local cache so the list updates immediately.
        await db.products.put(prod);
        await db.stockLevels.put({
          product_id: prod.id,
          quantity: row.openingQty ?? 0,
          updated_at: new Date().toISOString(),
        });
        if (row.costCents != null) {
          await db.meta.put({ key: `cost:${prod.id}`, value: row.costCents / 100 });
        }
      }

      setSummary({ created, movements });
      setStage('done');
      setSaving(false);
    } catch (err) {
      setError(friendlyError(err, role));
      setSaving(false);
    }
  };

  const invalidCount = parsed.filter((r) => !r.valid).length;

  if (!canWrite) {
    return (
      <div className="p-6">
        <PageHeader title="Opening stock" backTo="/stock" />
        <div className="bg-danger/20 border border-danger/50 rounded-xl p-6 text-center">
          <p className="text-danger">Only managers and owners can import opening stock.</p>
        </div>
      </div>
    );
  }

  if (stage === 'paste') {
    return (
      <div className="p-4 sm:p-6">
        <PageHeader title="Opening stock import" backTo="/stock" />
        <div className="mt-4 max-w-2xl">
          <p className="text-sm text-muted mb-4">
            Paste CSV or upload a file. Columns:{' '}
            <code className="text-fg">
              name, category, price, cost, opening_qty, threshold, barcode, unit, sku
            </code>
            . Only <span className="text-fg">name</span>, <span className="text-fg">price</span> and{' '}
            <span className="text-fg">opening_qty</span> are required.
          </p>
          <div className="flex gap-2 mb-4">
            <Button onClick={() => setCsvText(OPENING_CSV_TEMPLATE)} variant="secondary" size="sm">
              Load template
            </Button>
            <a
              href={'data:text/csv;charset=utf-8,' + encodeURIComponent(OPENING_CSV_TEMPLATE)}
              download="opening_stock_template.csv"
              className="min-h-tap inline-flex items-center gap-2 border border-border rounded-xl px-4 py-2 text-muted hover:text-fg focus:outline-none"
            >
              Download template
            </a>
          </div>
          <textarea
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            rows={12}
            className="w-full min-h-[200px] pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg font-mono text-sm focus:border-brand focus:outline-none"
            placeholder="name,category,price,cost,opening_qty,threshold,barcode,unit,sku
Tusker Lager 500ml,Beer,300,210,48,12,,piece,"
          />
          <div className="mt-3">
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleFile}
              className="block w-full text-sm text-muted file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-brand file:text-brand-fg"
            />
          </div>
          <div className="mt-4">
            <Button onClick={handlePaste} disabled={!csvText.trim()} fullWidth>
              Next: preview
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (stage === 'preview') {
    return (
      <div className="p-4 sm:p-6">
        <PageHeader title="Preview import" backTo="/stock" />
        <div className="mt-4 mb-4 flex items-center justify-between">
          <span className="text-sm text-muted">
            {parsed.length} row(s) parsed • {invalidCount} with errors
          </span>
          <Link to="/stock" className="text-sm text-brand underline">
            Back
          </Link>
        </div>
        {error && (
          <div className="mb-4 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
            {error}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/10">
                <th className="text-xs text-muted pb-3">#</th>
                <th className="text-xs text-muted pb-3">Product</th>
                <th className="text-xs text-muted pb-3">Category</th>
                <th className="text-xs text-muted pb-3 text-right">Price</th>
                <th className="text-xs text-muted pb-3 text-right">Cost</th>
                <th className="text-xs text-muted pb-3 text-right">Qty</th>
                <th className="text-xs text-muted pb-3 text-right">Threshold</th>
                <th className="text-xs text-muted pb-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {parsed.map((row, i) => (
                <tr
                  key={i}
                  className={`border-b border-white/10 ${row.valid ? '' : 'bg-danger/5'}`}
                >
                  <td className="py-2 text-xs text-muted">{i + 1}</td>
                  <td className="py-2 text-sm">{row.name || '—'}</td>
                  <td className="py-2 text-sm text-muted">{row.category || 'Uncategorised'}</td>
                  <td className="py-2 text-right num text-sm">
                    {row.priceCents != null ? formatKES(row.priceCents) : row.price || '—'}
                  </td>
                  <td className="py-2 text-right num text-sm">
                    {row.costCents != null ? formatKES(row.costCents) : row.cost || '—'}
                  </td>
                  <td className="py-2 text-right num text-sm">
                    {row.openingQty ?? row.opening_qty}
                  </td>
                  <td className="py-2 text-right num text-sm">
                    {row.thresholdQty ?? row.threshold}
                  </td>
                  <td className="py-2">
                    <Badge color={row.valid ? 'green' : 'red'} size="sm">
                      {row.valid ? 'OK' : row.errors.join('; ')}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {invalidCount > 0 && (
          <p className="mt-3 text-xs text-danger">Fix the rows marked in red before importing.</p>
        )}
        <div className="mt-6 flex gap-3">
          <Button onClick={() => setStage('paste')} variant="secondary">
            Back to paste
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={saving || invalidCount > 0 || parsed.length === 0}
            loading={saving}
          >
            Import {parsed.filter((r) => r.valid).length} product(s)
          </Button>
        </div>
      </div>
    );
  }

  // done
  return (
    <div className="p-4 sm:p-6">
      <PageHeader title="Import complete" backTo="/stock" />
      <div className="mt-8 max-w-lg">
        <div className="bg-success/10 border border-success/20 rounded-xl p-6 text-center">
          <p className="text-lg font-semibold text-success dark:text-success-400 mb-2">
            Import complete
          </p>
          <p className="text-sm text-muted">
            {summary?.created} product(s) created, {summary?.movements} opening stock movement(s)
            recorded.
          </p>
          <div className="mt-6 flex gap-3 justify-center">
            <Button
              onClick={() => {
                setCsvText('');
                setParsed([]);
                setSummary(null);
                setStage('paste');
              }}
              variant="secondary"
            >
              Import more
            </Button>
            <Link
              to="/stock"
              className="min-h-tap inline-flex items-center gap-2 bg-brand text-brand-fg px-4 py-2 rounded-xl font-semibold"
            >
              Go to stock list
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
