import { useState, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Button, PageHeader, useToast } from '@/components';
import { useAuth } from '@/auth';
import { useProducts, useSettings, useOpenShift, useDevicePreferences } from '@/db/hooks';
import type { ProductRow } from '@/types/db';
import { getCartSnapshot, addProduct, clearCart, toggleFavourite } from './cartStore';
import { enqueueCreateSale } from '@/sync';
import { ProductGrid } from './ProductGrid';
import { CartSheet } from './CartSheet';
import { SaleSuccess } from './SaleSuccess';
import { receiptToText } from './receiptText';
import { localSaleToReceipt } from './receiptData';
import { formatKES } from '@/lib/money';
import { friendlyError } from '@/lib/errors';
import { navigatorShareText } from '@/lib/clipboard';
import type { LocalSale, CreateSaleInput } from '@/types/domain';

export function SellPage(): JSX.Element {
  const { status, profile, role } = useAuth();
  const snap = getCartSnapshot();
  const { cart, totals } = snap;
  const settings = useSettings();
  const openShift = useOpenShift();
  const { receiptPaperWidth } = useDevicePreferences();
  const products = useProducts();
  const { show } = useToast();

  const [phase, setPhase] = useState<'cart' | 'success'>('cart');
  const [sale, setSale] = useState<LocalSale | null>(null);
  const productById = useMemo(() => {
    const map = new Map<string, ProductRow>();
    for (const p of products ?? []) map.set(p.id, p);
    return map;
  }, [products]);

  const handleAdd = useCallback(
    (productId: string) => {
      const product = productById.get(productId);
      if (!product) return;
      addProduct({
        productId: product.id,
        name: product.name,
        unitPriceCents: Math.round(product.price * 100),
        quantity: 1,
        unit: product.unit,
        trackStock: product.track_stock,
      });
    },
    [productById],
  );

  const handleShare = useCallback(async () => {
    if (!sale) return;
    const ctx = { clubName: settings.clubName, footer: settings.receiptFooter, cashierName: profile?.fullName ?? null };
    const text = receiptToText(localSaleToReceipt(sale, ctx), receiptPaperWidth);
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: 'Receipt', text });
      } else {
        await navigatorShareText(text);
        show('Receipt copied to clipboard', 'success');
      }
    } catch {
      show('Could not share the receipt.', 'error');
    }
  }, [sale, settings.clubName, settings.receiptFooter, profile?.fullName, receiptPaperWidth, show]);

  const handleCharge = async (input: CreateSaleInput) => {
    try {
      const result = await enqueueCreateSale(input);
      clearCart();
      setSale(result.sale);
      setPhase('success');
    } catch (err) {
      show(friendlyError(err, role), 'error');
    }
  };

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-bg flex flex-col items-center justify-center p-6">
        <h1 className="text-xl font-bold text-fg">Front Page Club</h1>
        <p className="mt-2 text-sm text-muted">Opening the till…</p>
      </div>
    );
  }

  if (settings.requireOpenShift && !openShift) {
    return (
      <div className="min-h-screen bg-bg p-6">
        <PageHeader title="Sell" backTo="/" />
        <div className="flex flex-col items-center justify-center py-10">
          <h3 className="text-lg font-semibold text-fg">Open shift to start selling</h3>
          <p className="mt-2 text-sm text-muted">Open a shift before your first sale of the day.</p>
          <div className="mt-6">
            <Link to="/shifts">
              <Button fullWidth>Open shift</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const handleNewSale = () => setPhase('cart');

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto p-3 sm:p-4">
        <PageHeader title="Sell" subtitle={cart.lines.length > 0 ? formatKES(totals.totalCents) + ' total in cart' : undefined} />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className={`lg:col-span-${cart.lines.length > 0 ? 7 : 12}`}>
            <ProductGrid
              onAdd={handleAdd}
              onToggleFavourite={toggleFavourite}
            />
          </div>
          {cart.lines.length > 0 && (
            <div className="lg:col-span-5 flex h-full flex-col">
              <CartSheet
                open
                onClose={() => clearCart()}
                onCharge={handleCharge}
              />
            </div>
          )}
        </div>
      </div>
      {phase === 'success' && sale && (
        <SaleSuccess sale={sale} onPrint={() => window.print()} onShare={handleShare} onNewSale={handleNewSale} />
      )}
    </div>
  );
}
