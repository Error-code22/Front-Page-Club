/**
 * Badge hook: number of unacknowledged alerts (`acknowledged_at is null`).
 *
 * Manager/owner only — returns 0 for cashiers and while offline.
 * Alerts are not mirrored in Dexie, so this reads the `alerts` table
 * directly (count only, head request). Results are cached in a module
 * variable with a single in-flight fetch so the app shell can call it on
 * every page without hammering the server. It refreshes on `ALERT_EVENT`
 * and when the browser comes back online. Safe to use from the shell.
 */
import { useEffect, useState } from 'react';
import { useAuth } from '@/auth';
import { ALERT_EVENT } from '@/sync/realtime';
import { supabase } from '@/lib/supabase';
import { withTimeout } from '@/lib/errors';

let cachedCount = 0;
let inflight: Promise<void> | null = null;

async function refreshCount(): Promise<void> {
  if (inflight) return inflight;
  inflight = (async (): Promise<void> => {
    try {
      const { error, count } = await withTimeout(
        supabase
          .from('alerts')
          .select('id', { head: true, count: 'exact' })
          .is('acknowledged_at', null),
        15_000,
      );
      if (!error && count !== null) cachedCount = count;
    } catch {
      // Offline or server failure: keep the last known value.
    } finally {
      inflight = null;
    }
  })();
  await inflight;
}

export function useUnacknowledgedAlertCount(): number {
  const { role } = useAuth();
  const isManager = role === 'owner' || role === 'manager';
  const [count, setCount] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;

    const refreshAndSet = async (): Promise<void> => {
      if (!isManager || typeof navigator === 'undefined' || !navigator.onLine) {
        if (!cancelled) setCount(0);
        return;
      }
      await refreshCount();
      if (!cancelled) setCount(cachedCount);
    };

    void refreshAndSet();

    const onAlert = (): void => {
      void refreshAndSet();
    };
    const onOnline = (): void => {
      void refreshAndSet();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener(ALERT_EVENT, onAlert);
      window.addEventListener('online', onOnline);
    }
    return (): void => {
      cancelled = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener(ALERT_EVENT, onAlert);
        window.removeEventListener('online', onOnline);
      }
    };
  }, [isManager]);

  return isManager ? count : 0;
}
