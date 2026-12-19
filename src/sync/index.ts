/**
 * Sync barrel — everything that moves data between Dexie and Supabase.
 * See docs/CONTRACTS.md §4 for the full contract.
 */
export {
  enqueueCreateSale,
  enqueueOpenShift,
  enqueueCloseShift,
  enqueueAddCustomer,
  enqueueRecordTabPayment,
  retryOutboxItem,
  dismissOutboxItem,
  exportUnsyncedSales,
  buildUnsyncedSalesJson,
  OUTBOX_CHANGED_EVENT,
} from './outbox';
export type { CreateSaleEnqueueResult } from './outbox';
export {
  startSync,
  stopSync,
  syncNow,
  processOutboxOnce,
  classifyError,
  backoffDelayMs,
} from './engine';
export type { ErrorClass, ProcessOutboxResult } from './engine';
export { pullAll } from './pull';
export { useSyncStatus, useClockDriftWarning } from './status';
export {
  startRealtime,
  stopRealtime,
  useRealtimeEvent,
  ALERT_EVENT,
  DATA_CHANGED_EVENT,
} from './realtime';
export type { DataChangedTable, DataChangedDetail } from './realtime';
