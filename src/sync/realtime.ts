/**
 * Supabase Realtime subscriptions for stock/products (all staff) and
 * low-stock alerts (managers/owners only). Cleans up on logout/offline and
 * re-subscribes on reconnect. Best-effort: never throws to callers.
 */
import { useEffect, useRef } from 'react';
import type { RealtimeChannel, RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { getCachedProfile } from '@/db/meta';
import { withTimeout } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { pullAll } from './pull';
import type { AlertRow } from '@/types/db';

export const ALERT_EVENT = 'fpc:alert';
export const DATA_CHANGED_EVENT = 'fpc:data-changed';

export type DataChangedTable = 'stock_levels' | 'products' | 'alerts';
export interface DataChangedDetail {
  table: DataChangedTable;
}

const CHANNEL_NAME = 'fpc-realtime';
const REFRESH_DEBOUNCE_MS = 500;
const REQUEST_TIMEOUT_MS = 15_000;

let channel: RealtimeChannel | null = null;
let subscribed = false;
let subscribing = false;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let pendingTable: DataChangedTable = 'products';
let offlineListenerAttached = false;
let generation = 0;

function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function dispatchEvent<T>(name: string, detail: T): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<T>(name, { detail }));
  }
}

function scheduleRefresh(table: DataChangedTable): void {
  pendingTable = table;
  if (refreshTimer !== null) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    const table = pendingTable;
    dispatchEvent<DataChangedDetail>(DATA_CHANGED_EVENT, { table });
    void pullAll().catch(() => undefined);
  }, REFRESH_DEBOUNCE_MS);
}

function handleOffline(): void {
  stopRealtime();
}

function removeChannelQuietly(ch: RealtimeChannel | null): void {
  if (!ch) return;
  try {
    void Promise.resolve(supabase.removeChannel(ch)).catch(() => undefined);
  } catch {
    // Ignore teardown errors.
  }
}

export function startRealtime(): void {
  if (subscribed || subscribing) return;
  if (!isOnline()) return;
  subscribing = true;
  const gen = generation;

  void (async () => {
    try {
      const { data, error } = await withTimeout(supabase.auth.getSession(), REQUEST_TIMEOUT_MS);
      if (gen !== generation || error || !data.session) return;

      const profile = await getCachedProfile();
      const isManager = profile?.role === 'owner' || profile?.role === 'manager';

      let next = supabase
        .channel(CHANNEL_NAME)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'stock_levels' },
          () => scheduleRefresh('stock_levels'),
        )
        .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () =>
          scheduleRefresh('products'),
        );

      if (isManager) {
        next = next.on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'alerts' },
          (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
            const row = payload.new as unknown as AlertRow;
            dispatchEvent<AlertRow>(ALERT_EVENT, row);
            dispatchEvent<DataChangedDetail>(DATA_CHANGED_EVENT, { table: 'alerts' });
          },
        );
      }

      if (gen !== generation) {
        removeChannelQuietly(next);
        return;
      }

      next.subscribe();
      channel = next;
      subscribed = true;

      if (typeof window !== 'undefined' && !offlineListenerAttached) {
        window.addEventListener('offline', handleOffline);
        offlineListenerAttached = true;
      }
    } catch {
      // Realtime is best-effort; polling/pull still works.
    } finally {
      if (gen === generation) subscribing = false;
    }
  })();
}

export function stopRealtime(): void {
  generation += 1;
  const current = channel;
  channel = null;
  subscribed = false;
  subscribing = false;
  if (refreshTimer !== null) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
  if (typeof window !== 'undefined' && offlineListenerAttached) {
    window.removeEventListener('offline', handleOffline);
    offlineListenerAttached = false;
  }
  removeChannelQuietly(current);
}

/** Subscribe to a window CustomEvent for the lifetime of the component. */
export function useRealtimeEvent<T>(event: string, handler: (detail: T) => void): void {
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);
  useEffect(() => {
    const listener = (e: Event): void => {
      handlerRef.current((e as CustomEvent<T>).detail);
    };
    window.addEventListener(event, listener);
    return () => window.removeEventListener(event, listener);
  }, [event]);
}
