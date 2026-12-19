/**
 * Add / edit a product. Manager/owner only. Writes products, categories
 * (inline create) and product_costs via Supabase, then upserts into Dexie.
 * Online-only.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, PageHeader } from '@/components';
import { useAuth } from '@/auth';
import { supabase } from '@/lib/supabase';
import { parseAmountToCents, fromCents } from '@/lib/money';
import { parseQuantity } from '@/lib/quantity';
import { friendlyError } from '@/lib/errors';
import { uploadProductImage, deleteProductImage, productImageStoragePath } from '@/lib/storage';
import { db } from '@/db/dexie';
import { z } from 'zod';
import type { ProductRow, CategoryRow } from '@/types/db';

const formSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required.'),
  category: z.string().min(1, 'Pick or create a category.'),
  unit: z.string().min(1, 'Unit is required.'),
  price: z.string().min(1, 'Price is required.'),
  cost: z.string(),
  barcode: z.string(),
  sku: z.string(),
  lowStockThreshold: z.string(),
  trackStock: z.boolean(),
  isActive: z.boolean(),
});

type FormValues = z.infer<typeof formSchema>;

export interface ProductFormPageProps {
  productId?: string;
}

export function ProductFormPage({ productId }: ProductFormPageProps): JSX.Element {
  const { role } = useAuth();
  const navigate = useNavigate();
  const isEdit = Boolean(productId);
  const [product, setProduct] = useState<ProductRow | null>(null);
  const [loading, setLoading] = useState(isEdit);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [showNewCategory, setShowNewCategory] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ---------- image ----------
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [removeExistingImage, setRemoveExistingImage] = useState(false);

  const [form, setForm] = useState<FormValues>({
    name: '',
    category: '',
    unit: 'piece',
    price: '',
    cost: '',
    barcode: '',
    sku: '',
    lowStockThreshold: '5',
    trackStock: true,
    isActive: true,
  });

  const loadCategories = useCallback(async () => {
    const { data, error: err } = await supabase.from('categories').select('*').order('name');
    if (err) {
      setError(friendlyError(err, role));
      return;
    }
    setCategories((data ?? []) as CategoryRow[]);
  }, [role]);

  const loadProduct = useCallback(async () => {
    if (!productId) return;
    setLoading(true);
    const { data, error: err } = await supabase
      .from('products')
      .select('*')
      .eq('id', productId)
      .single();
    if (err) {
      setError(friendlyError(err, role));
      setLoading(false);
      return;
    }
    const row = data as ProductRow;
    setProduct(row);
    setForm({
      name: row.name,
      category: row.category_id ?? '',
      unit: row.unit,
      price: fromCents(Math.round(row.price * 100)).toString(),
      cost: '',
      barcode: row.barcode ?? '',
      sku: row.sku ?? '',
      lowStockThreshold: String(row.low_stock_threshold),
      trackStock: row.track_stock,
      isActive: row.is_active,
    });
    // Cost price is only visible to managers/owners (RLS).
    const { data: costRow } = await supabase
      .from('product_costs')
      .select('cost_price')
      .eq('product_id', productId)
      .maybeSingle();
    if (costRow && typeof costRow.cost_price === 'number') {
      setForm((prev) => ({
        ...prev,
        cost: fromCents(Math.round(costRow.cost_price * 100)).toString(),
      }));
    }
    // Show existing image preview when editing.
    if (row.image_url) {
      setImagePreview(row.image_url);
    }
    setLoading(false);
  }, [productId, role]);

  useEffect(() => {
    void loadCategories();
    if (productId) void loadProduct();
  }, [productId, loadCategories, loadProduct]);

  const handleChange = (field: keyof FormValues, value: string | boolean) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setError(null);
  };

  const handleCategorySelect = (value: string) => {
    if (value === '__new__') {
      setShowNewCategory(true);
      handleChange('category', '');
    } else {
      setShowNewCategory(false);
      handleChange('category', value);
    }
  };

  const handleCreateCategory = async () => {
    const name = newCategory.trim();
    if (!name) {
      setError('Enter a category name.');
      return;
    }
    const duplicate = categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (duplicate) {
      handleChange('category', duplicate.id);
      setShowNewCategory(false);
      setNewCategory('');
      return;
    }
    setCreatingCategory(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('categories')
      .insert({ name })
      .select('*')
      .single();
    setCreatingCategory(false);
    if (err) {
      setError(friendlyError(err, role));
      return;
    }
    const created = data as CategoryRow;
    setCategories((prev) => [...prev, created]);
    handleChange('category', created.id);
    setNewCategory('');
    setShowNewCategory(false);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (role !== 'owner' && role !== 'manager') return;
    setError(null);
    const parsed = formSchema.safeParse(form);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid form.');
      return;
    }
    const priceCents = parseAmountToCents(form.price);
    if (priceCents === null || priceCents <= 0) {
      setError('Enter a valid selling price greater than zero.');
      return;
    }
    let costCents: number | null = null;
    if (form.cost.trim() !== '') {
      costCents = parseAmountToCents(form.cost);
      if (costCents === null || costCents < 0) {
        setError('Enter a valid cost price or leave it empty.');
        return;
      }
    }
    let threshold = 5;
    if (form.lowStockThreshold.trim() !== '') {
      const parsedThreshold = parseQuantity(form.lowStockThreshold);
      if (parsedThreshold === null) {
        setError('Low stock threshold must be a whole number.');
        return;
      }
      threshold = parsedThreshold;
    }
    if (!form.category) {
      setError('Pick or create a category.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        category_id: form.category,
        unit: form.unit,
        price: priceCents / 100,
        barcode: form.barcode.trim() || null,
        sku: form.sku.trim() || null,
        track_stock: form.trackStock,
        low_stock_threshold: threshold,
        is_active: form.isActive,
      };

      let saved: ProductRow;
      if (!isEdit) {
        const { data: created, error: err } = await supabase
          .from('products')
          .insert(payload)
          .select('*')
          .single();
        if (err) {
          setError(friendlyError(err, role));
          setSaving(false);
          return;
        }
        saved = created as ProductRow;
        await db.stockLevels.put({
          product_id: saved.id,
          quantity: 0,
          updated_at: new Date().toISOString(),
        });
      } else {
        if (!product || !productId) {
          setSaving(false);
          return;
        }
        const { data: updated, error: err } = await supabase
          .from('products')
          .update(payload)
          .eq('id', productId)
          .select('*')
          .single();
        if (err) {
          setError(friendlyError(err, role));
          setSaving(false);
          return;
        }
        saved = (updated as ProductRow) ?? {
          ...product,
          ...payload,
          updated_at: new Date().toISOString(),
        };
      }

      await db.products.put(saved);

      // ---------- image upload / removal ----------
      let imageUrl: string | null = null;
      if (removeExistingImage && saved.image_url) {
        const storagePath = productImageStoragePath(saved.image_url);
        if (storagePath) {
          try {
            await deleteProductImage(storagePath);
          } catch {
            // Best-effort cleanup; the product row is still cleared below.
          }
        }
        imageUrl = null;
      } else if (imageFile) {
        const uploaded = await uploadProductImage(saved.id, imageFile);
        imageUrl = uploaded.publicUrl;
      } else {
        imageUrl = saved.image_url ?? null;
      }

      if (imageUrl !== saved.image_url) {
        const { error: imgErr } = await supabase
          .from('products')
          .update({ image_url: imageUrl })
          .eq('id', saved.id);
        if (imgErr) {
          setError(friendlyError(imgErr, role));
          setSaving(false);
          return;
        }
        await db.products.put({ ...saved, image_url: imageUrl });
      }

      if (costCents !== null) {
        const { error: costErr } = await supabase
          .from('product_costs')
          .upsert({ product_id: saved.id, cost_price: costCents / 100 });
        if (costErr) {
          setError(friendlyError(costErr, role));
          setSaving(false);
          return;
        }
        await db.meta.put({ key: `cost:${saved.id}`, value: costCents / 100 });
      }

      setSaving(false);
      navigate('/stock');
    } catch (err) {
      setError(friendlyError(err, role));
      setSaving(false);
    }
  };

  if (role !== 'owner' && role !== 'manager') {
    return (
      <div className="p-6">
        <PageHeader title={isEdit ? 'Edit product' : 'Add product'} backTo="/stock" />
        <div className="bg-danger/20 border border-danger/50 rounded-xl p-6 text-center">
          <p className="text-danger">Only managers and owners can manage products.</p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-4 sm:p-6">
        <PageHeader title="Edit product" backTo="/stock" />
        <p className="mt-8 text-center text-sm text-muted">Loading…</p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title={isEdit ? 'Edit product' : 'Add product'}
        backTo="/stock"
        subtitle={isEdit && product ? `Editing ${product.name}` : undefined}
      />
      {error && (
        <div className="mt-4 bg-danger/10 border border-danger/20 rounded-lg p-3 text-danger text-sm">
          {error}
        </div>
      )}
      <form onSubmit={handleSubmit} className="mt-4 space-y-4 max-w-3xl" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-muted mb-1" htmlFor="product-name">
              Product name *
            </label>
            <input
              id="product-name"
              type="text"
              value={form.name}
              onChange={(e) => handleChange('name', e.target.value)}
              className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg focus:border-brand focus:outline-none"
              autoFocus
            />
          </div>
          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2 text-sm text-fg">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={() => handleChange('isActive', !form.isActive)}
                className="accent-brand"
              />
              Active (soft delete only — never hard deleted)
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-muted mb-1" htmlFor="product-category">
              Category *
            </label>
            <select
              id="product-category"
              value={showNewCategory ? '__new__' : form.category}
              onChange={(e) => handleCategorySelect(e.target.value)}
              className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg focus:border-brand focus:outline-none"
            >
              <option value="">— Choose category —</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value="__new__">+ New category…</option>
            </select>
            {showNewCategory && (
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  placeholder="New category name"
                  aria-label="New category name"
                  className="flex-1 min-w-0 min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg focus:border-brand focus:outline-none"
                />
                <Button
                  size="sm"
                  onClick={handleCreateCategory}
                  loading={creatingCategory}
                  variant="secondary"
                >
                  Create
                </Button>
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs text-muted mb-1" htmlFor="product-unit">
              Unit
            </label>
            <select
              id="product-unit"
              value={form.unit}
              onChange={(e) => handleChange('unit', e.target.value)}
              className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg focus:border-brand focus:outline-none"
            >
              <option value="piece">piece</option>
              <option value="bottle">bottle</option>
              <option value="can">can</option>
              <option value="pack">pack</option>
              <option value="kg">kg</option>
              <option value="liter">liter</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-muted mb-1" htmlFor="product-price">
              Selling price (KSh) *
            </label>
            <input
              id="product-price"
              type="text"
              inputMode="decimal"
              value={form.price}
              onChange={(e) => handleChange('price', e.target.value)}
              className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg num focus:border-brand focus:outline-none"
              placeholder="0.00"
            />
          </div>
          <div>
            <label className="block text-xs text-muted mb-1" htmlFor="product-cost">
              Cost price (KSh, manager+)
            </label>
            <input
              id="product-cost"
              type="text"
              inputMode="decimal"
              value={form.cost}
              onChange={(e) => handleChange('cost', e.target.value)}
              className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg num focus:border-brand focus:outline-none"
              placeholder="0.00"
            />
          </div>
          <div>
            <label className="block text-xs text-muted mb-1" htmlFor="product-threshold">
              Low stock threshold
            </label>
            <input
              id="product-threshold"
              type="text"
              inputMode="numeric"
              value={form.lowStockThreshold}
              onChange={(e) => handleChange('lowStockThreshold', e.target.value)}
              className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg num focus:border-brand focus:outline-none"
              placeholder="5"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-muted mb-1" htmlFor="product-barcode">
              Barcode
            </label>
            <input
              id="product-barcode"
              type="text"
              value={form.barcode}
              onChange={(e) => handleChange('barcode', e.target.value)}
              className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg focus:border-brand focus:outline-none"
              placeholder="Scan or type"
            />
          </div>
          <div>
            <label className="block text-xs text-muted mb-1" htmlFor="product-sku">
              SKU
            </label>
            <input
              id="product-sku"
              type="text"
              value={form.sku}
              onChange={(e) => handleChange('sku', e.target.value)}
              className="w-full min-h-tap pl-3 pr-3 py-2 rounded-xl border border-border bg-surface-2 text-fg focus:border-brand focus:outline-none"
              placeholder="e.g. BEER-001"
            />
          </div>
        </div>

        {/* Product image */}
        <div className="space-y-3">
          <label className="block text-xs text-muted mb-1">Product image</label>
          <div className="flex items-start gap-3">
            {imagePreview && (
              <img
                src={imagePreview}
                alt={form.name}
                className="w-24 h-24 rounded-xl object-cover border border-border bg-surface-2"
              />
            )}
            <div className="flex-1">
              <input
                id="product-image"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setImageFile(file);
                  if (file) {
                    setImagePreview(URL.createObjectURL(file));
                    setRemoveExistingImage(false);
                  }
                }}
                className="block w-full text-sm text-muted file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-brand file:text-brand-fg"
              />
              {imagePreview && !imageFile && (
                <p className="text-[11px] text-muted mt-1">Current image</p>
              )}
              {product?.image_url && !removeExistingImage && !imageFile && (
                <button
                  type="button"
                  onClick={() => setRemoveExistingImage(true)}
                  className="text-xs text-danger underline underline-offset-4 hover:text-danger"
                >
                  Remove image
                </button>
              )}
            </div>
          </div>
          <p className="text-[11px] text-muted">
            Max 5 MB. JPG, PNG, WEBP or GIF. Image shows on product tiles and receipts.
          </p>
        </div>

        <div className="flex items-start gap-2">
          <input
            id="product-track"
            type="checkbox"
            checked={form.trackStock}
            onChange={() => handleChange('trackStock', !form.trackStock)}
            className="accent-brand mt-1"
          />
          <label htmlFor="product-track" className="text-sm text-fg">
            Track stock (uncheck for untracked items like services)
          </label>
        </div>

        <div className="flex gap-3 pt-4">
          <Button type="submit" loading={saving} disabled={saving}>
            {isEdit ? 'Save changes' : 'Create product'}
          </Button>
          <Link
            to="/stock"
            className="min-h-tap inline-flex items-center gap-2 border border-border rounded-xl px-4 py-2 text-muted hover:text-fg focus:outline-none"
          >
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}
