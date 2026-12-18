/**
 * Reactive sync status for the header indicator. Reads outbox/localSales/meta
 * from Dexie and syncing/lastError from the engine's tiny external store.
 */
import { useSyncExternalStore, useCallback, useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/dexie';
import { META } from '@/db/meta';
import { getEngineState, subscribeStatus } from './internalState';
import type { SyncStatus } from '@/types/domain';

export function useSyncStatus(): SyncStatus {
  const engine = useSyncExternalStore(subscribeStatus, getEngineState);
  const outbox = useLiveQuery(() => db.outbox.toArray(), []);
  const sales = useLiveQuery(() => db.localSales.toArray(), []);
  const meta = useLiveQuery(() => db.meta.toArray(), []);
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
    }
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const metaMap = useCallback(() => {
    const map = new Map<string, unknown>();
    for (const row of meta ?? []) map.set(row.key, row.value);
    return map;
  }, [meta]);

  return {
    online,
    syncing: engine.syncing,
    pendingCount: outbox
      ? outbox.filter((item) => item.status === 'pending' || item.status === 'sending').length
      : 0,
    failedCount: outbox ? outbox.filter((item) => item.status === 'failed').length : 0,
    unsyncedSalesCount: sales ? sales.filter((sale) => !sale.synced).length : 0,
    lastSyncAt: (() => {
      const value = metaMap().get(META.lastSyncAt);
      return typeof value === 'string' ? value : null;
    })(),
    lastError: engine.lastError ?? null,
  };
}

export function useClockDriftWarning(): string | null {
  const value = useLiveQuery(async () => {
    const row = await db.meta.get(META.clockDrift);
    return row ? (row.value as string) : null;
  }, []);
  return value ?? null;
}
