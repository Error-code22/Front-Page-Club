/** Reactive read hooks over the local Dexie database (UI reads ONLY from Dexie). */
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './dexie';
import { META, getDeviceId } from './meta';
import { settingsRowsToAppSettings } from './settings';
import { computeAvailableStock } from './stock';
import { PREF_KEYS, parseDevicePreferences } from '@/lib/preferences';
import type {
  CategoryRow,
  CustomerRow,
  ProductRow,
  SettingRow,
  StockLevelRow,
} from '@/types/db';
import type {
  AppSettings,
  DevicePreferences,
  LocalSale,
  OpenShiftMeta,
  OutboxItem,
} from '@/types/domain';

export function useProducts(): ProductRow[] | undefined {
  return useLiveQuery(() => db.products.toArray(), []);
}

export function useCategories(): CategoryRow[] | undefined {
  return useLiveQuery(() => db.categories.orderBy('name').toArray(), []);
}

export function useStockLevels(): StockLevelRow[] | undefined {
  return useLiveQuery(() => db.stockLevels.toArray(), []);
}

export function useCustomers(): CustomerRow[] | undefined {
  return useLiveQuery(() => db.customers.orderBy('name').toArray(), []);
}

export function useLocalSales(): LocalSale[] | undefined {
  return useLiveQuery(() => db.localSales.orderBy('createdAt').reverse().toArray(), []);
}

export function useOutboxItems(): OutboxItem[] | undefined {
  return useLiveQuery(() => db.outbox.orderBy('createdAt').toArray(), []);
}

export function useSettingsRows(): SettingRow[] | undefined {
  return useLiveQuery(() => db.settings.toArray(), []);
}

export function useSettings(): AppSettings {
  const rows = useSettingsRows();
  return useMemo(() => settingsRowsToAppSettings(rows ?? []), [rows]);
}

export function useDevicePreferences(): DevicePreferences {
  const rows = useLiveQuery(
    () => db.meta.where('key').anyOf(Object.values(PREF_KEYS)).toArray(),
    [],
  );
  return useMemo(() => parseDevicePreferences(rows ?? []), [rows]);
}

/** This device's id (creates one on first read). `null` while loading. */
export function useDeviceId(): string | null {
  const [value, setValue] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void getDeviceId().then((id) => {
      if (!cancelled) setValue(id);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return value;
}

/** Locally tracked open shift (set when opening, cleared when closing). */
export function useOpenShift(): OpenShiftMeta | null {
  const value = useLiveQuery(async () => {
    const row = await db.meta.get(META.openShift);
    return row?.value ?? null;
  }, []);
  if (value && typeof value === 'object' && 'id' in value) return value as OpenShiftMeta;
  return null;
}

/** Generic reactive meta value. */
export function useMetaValue<T>(key: string): T | undefined {
  return useLiveQuery(async () => {
    const row = await db.meta.get(key);
    return row ? (row.value as T) : undefined;
  }, [key]);
}

/**
 * Available stock per product id = stock_levels.quantity − this device's
 * un-synced sale quantities. (Sell screen uses this; negative = warning only.)
 */
export function useAvailableStock(): Record<string, number> {
  const levels = useLiveQuery(() => db.stockLevels.toArray(), []);
  const unsynced = useLiveQuery(() => db.localSales.filter((s) => !s.synced).toArray(), []);
  return useMemo(() => computeAvailableStock(levels ?? [], unsynced ?? []), [levels, unsynced]);
}
