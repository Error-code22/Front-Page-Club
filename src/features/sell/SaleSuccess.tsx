import { useEffect, useState } from 'react';
import { Button } from '@/components';
import { useSettings } from '@/db/hooks';
import { getDevicePreferences } from '@/lib/preferences';
import { ReceiptFromSale } from './Receipt';
import type { LocalSale } from '@/types/domain';

export interface SaleSuccessProps {
  sale: LocalSale;
  onPrint: () => void;
  onShare: () => void;
  onNewSale: () => void;
}

export function SaleSuccess({ sale, onPrint, onShare, onNewSale }: SaleSuccessProps): JSX.Element {
  const settings = useSettings();
  const [paperWidth, setPaperWidth] = useState<'58' | '80'>('58');
  const ctx = {
    clubName: settings.clubName,
    footer: settings.receiptFooter,
    cashierName: sale.cashierName ?? null,
  };

  useEffect(() => {
    void getDevicePreferences().then((prefs) => setPaperWidth(prefs.receiptPaperWidth));
  }, []);

  return (
    <div className="flex flex-col items-center justify-center py-6 sm:py-10 gap-6">
      <div className="flex items-center gap-2 bg-success/10 text-success rounded-2xl px-4 py-2">
        <span className="text-xl">✔</span>
        <h2 className="font-semibold">Sale complete</h2>
      </div>
      <ReceiptFromSale sale={sale} paperWidth={paperWidth} ctx={ctx} showControls={false} />
      <div className="flex gap-3 sm:gap-4">
        <Button onClick={onPrint} fullWidth>
          Print receipt
        </Button>
        <Button variant="ghost" onClick={onShare} fullWidth>
          Share receipt
        </Button>
        <Button variant="secondary" onClick={onNewSale} fullWidth>
          New sale
        </Button>
      </div>
    </div>
  );
}
