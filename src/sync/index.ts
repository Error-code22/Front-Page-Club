/**
 * TEMPORARY Phase 0 stub — task T2 (sync-engine) replaces everything in
 * `src/sync/**` with the real implementation. Kept only so parallel Wave 1
 * tasks (auth) can compile against the documented `@/sync` barrel.
 */
import type { SyncNowResult, SyncStatus } from '@/types/domain';

export function startSync(): void {}

export function stopSync(): void {}

export async function syncNow(): Promise<SyncNowResult> {
  return { ok: false, error: 'Sync engine not installed yet' };
}

export async function pullAll(): Promise<void> {}

export function useSyncStatus(): SyncStatus {
  return {
    online: true,
    syncing: false,
    pendingCount: 0,
    failedCount: 0,
    unsyncedSalesCount: 0,
    lastSyncAt: null,
    lastError: null,
  };
}
