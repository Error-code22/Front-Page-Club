/**
 * Sync engine: drains the outbox FIFO, classifies failures, backs off and
 * keeps the UI status store up to date. Never throws to callers.
 */
import { db } from '@/db/dexie';
import { META, closeShiftResultKey, deleteMeta, setMeta } from '@/db/meta';
import { errorMessage, friendlyError, isRetryableError } from '@/lib/errors';
import { toCents } from '@/lib/money';
import { clockDriftWarning, nowIso } from '@/lib/time';
import { getEngineState, notifyStatusChanged, setEngineState } from './internalState';
import { createSalePayloadSchema, parseOutboxPayload } from './payloads';
import { OUTBOX_CHANGED_EVENT } from './outbox';
import { pullAll } from './pull';
import { startRealtime, stopRealtime } from './realtime';
import { sendOutboxItem } from './senders';
import type { ValidatedOutboxPayload } from './payloads';
import type { SendOutcome } from './senders';
import type { CloseShiftResultMeta, OutboxItem, SyncNowResult } from '@/types/domain';

export type ErrorClass = 'retryable' | 'permanent';

export interface ProcessOutboxResult {
  processed: number;
  failed: number;
  stoppedByError: boolean;
}

const BACKOFF_BASE_MS = 2_000;
const BACKOFF_CAP_MS = 300_000;
const OUTBOX_DEBOUNCE_MS = 50;
const PENDING_INTERVAL_MS = 30_000;
const PULL_INTERVAL_MS = 60_000;

// ---------- error classification / backoff --------------------------------
export function classifyError(error: unknown): { kind: ErrorClass; message: string } {
  return {
    kind: isRetryableError(error) ? 'retryable' : 'permanent',
    message: errorMessage(error) || 'Unknown error',
  };
}

/** Exponential backoff with ±25 % jitter, capped at 5 minutes. `attempts` >= 1. */
export function backoffDelayMs(attempts: number, random: () => number = Math.random): number {
  const safeAttempts = Math.max(1, Math.floor(attempts));
  const exponent = Math.min(safeAttempts, 8) - 1;
  const base = BACKOFF_BASE_MS * 2 ** exponent;
  const jitter = 0.75 + 0.5 * Math.min(1, Math.max(0, random()));
  return Math.min(BACKOFF_CAP_MS, Math.round(base * jitter));
}

function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

// ---------- cycle ---------------------------------------------------------
let cycleRunning = false;

async function markFailed(item: OutboxItem, message: string): Promise<void> {
  await db.transaction('rw', db.outbox, db.localSales, async () => {
    await db.outbox.update(item.id, {
      status: 'failed',
      attempts: item.attempts + 1,
      lastError: message,
    });
    if (item.type === 'create_sale') {
      const parsed = createSalePayloadSchema.safeParse(item.payload);
      if (parsed.success) {
        await db.localSales.update(parsed.data.id, { failed: true, syncError: message });
      }
    }
  });
}

async function handleSuccess(
  item: OutboxItem,
  value: ValidatedOutboxPayload,
  outcome: SendOutcome,
): Promise<void> {
  if (outcome.type === 'create_sale' && value.type === 'create_sale') {
    const result = outcome.result;
    await db.transaction('rw', db.localSales, db.outbox, async () => {
      await db.localSales.update(value.payload.id, {
        synced: true,
        failed: false,
        syncError: null,
        serverReceiptNo: result.receipt_no,
        serverTotalCents: toCents(result.total),
      });
      await db.outbox.delete(item.id);
    });

    const drift = clockDriftWarning(value.payload.sold_at);
    if (drift) await setMeta(META.clockDrift, drift);
    else await deleteMeta(META.clockDrift);

    try {
      await pullAll();
    } catch {
      // Pull failures never fail an otherwise-synced sale.
    }
    return;
  }

  if (outcome.type === 'close_shift' && value.type === 'close_shift') {
    const result = outcome.result;
    const meta: CloseShiftResultMeta = {
      shiftId: value.payload.shift_id,
      expectedCents: toCents(result.expected_cash),
      countedCents: toCents(result.counted_cash),
      varianceCents: toCents(result.variance),
      syncedAt: nowIso(),
    };
    await db.transaction('rw', db.outbox, db.meta, async () => {
      await db.meta.put({ key: closeShiftResultKey(value.payload.shift_id), value: meta });
      await db.outbox.delete(item.id);
    });
    return;
  }

  await db.outbox.delete(item.id);
}

/**
 * Process the outbox once, FIFO. Resets stale `sending` items first.
 * `ignoreBackoff` is used when the person taps "Sync now" or the connection just
 * came back: waiting out a 5-minute retry timer then would just look broken.
 * A retryable failure stops the cycle; permanent failures are recorded and
 * the cycle continues. Never throws.
 */
export async function processOutboxOnce(
  options: { ignoreBackoff?: boolean } = {},
): Promise<ProcessOutboxResult> {
  if (cycleRunning) return { processed: 0, failed: 0, stoppedByError: false };
  if (!isOnline()) return { processed: 0, failed: 0, stoppedByError: false };

  cycleRunning = true;
  let processed = 0;
  let failed = 0;
  let stoppedByError = false;
  let cycleError: string | null = null;
  setEngineState({ syncing: true });
  notifyStatusChanged();

  try {
    await db.outbox.where('status').equals('sending').modify({ status: 'pending' });

    const now = nowIso();
    const pending = (await db.outbox.toArray()).filter(
      (item) =>
        item.status === 'pending' && (options.ignoreBackoff === true || item.nextAttemptAt <= now),
    );
    pending.sort((a, b) => {
      if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
      if (a.id === b.id) return 0;
      return a.id < b.id ? -1 : 1;
    });

    for (const item of pending) {
      const parsed = parseOutboxPayload(item);
      if (!parsed.ok) {
        await markFailed(item, `Invalid payload: ${parsed.message}`);
        failed += 1;
        notifyStatusChanged();
        continue;
      }

      await db.outbox.update(item.id, { status: 'sending' });
      try {
        const outcome = await sendOutboxItem(parsed.value);
        await handleSuccess(item, parsed.value, outcome);
        processed += 1;
        notifyStatusChanged();
      } catch (err) {
        const { kind, message } = classifyError(err);
        if (kind === 'retryable') {
          const lastError = friendlyError(err, null) || message;
          const attempts = item.attempts + 1;
          await db.outbox.update(item.id, {
            status: 'pending',
            attempts,
            lastError,
            nextAttemptAt: new Date(Date.now() + backoffDelayMs(attempts)).toISOString(),
          });
          cycleError = lastError;
          stoppedByError = true;
          notifyStatusChanged();
          break;
        }
        const lastError = friendlyError(err, 'owner') || message;
        await markFailed(item, lastError);
        failed += 1;
        notifyStatusChanged();
      }
    }

    if (processed > 0) await setMeta(META.lastSyncAt, nowIso());
  } catch (err) {
    cycleError = errorMessage(err) || 'Sync failed.';
    stoppedByError = true;
  } finally {
    setEngineState({ syncing: false, lastError: cycleError });
    notifyStatusChanged();
    cycleRunning = false;
  }

  return { processed, failed, stoppedByError };
}

// ---------- lifecycle -----------------------------------------------------
let started = false;
let outboxTimer: ReturnType<typeof setTimeout> | null = null;
let pendingTimer: ReturnType<typeof setInterval> | null = null;
let pullTimer: ReturnType<typeof setInterval> | null = null;

async function hasPendingOutbox(): Promise<boolean> {
  const count = await db.outbox.where('status').anyOf('pending', 'sending').count();
  return count > 0;
}

const onOnline = (): void => {
  void processOutboxOnce({ ignoreBackoff: true });
  startRealtime();
  void pullAll();
};

const onVisibilityChange = (): void => {
  if (typeof document === 'undefined') return;
  if (document.visibilityState !== 'visible' || !isOnline()) return;
  void processOutboxOnce({ ignoreBackoff: true });
  void pullAll();
};

const onOutboxChanged = (): void => {
  if (outboxTimer !== null) clearTimeout(outboxTimer);
  outboxTimer = setTimeout(() => {
    outboxTimer = null;
    if (isOnline()) void processOutboxOnce();
  }, OUTBOX_DEBOUNCE_MS);
};

export function startSync(): void {
  if (started) return;
  started = true;
  try {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', onOnline);
      window.addEventListener(OUTBOX_CHANGED_EVENT, onOutboxChanged);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    pendingTimer = setInterval(() => {
      if (!isOnline()) return;
      void hasPendingOutbox()
        .then((hasPending) => {
          if (hasPending) void processOutboxOnce();
        })
        .catch(() => undefined);
    }, PENDING_INTERVAL_MS);
    pullTimer = setInterval(() => {
      if (!isOnline()) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void pullAll();
    }, PULL_INTERVAL_MS);

    if (isOnline()) {
      void processOutboxOnce();
      void pullAll();
      startRealtime();
    }
  } catch {
    // Sync must never crash the app shell.
  }
}

export function stopSync(): void {
  started = false;
  try {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', onOnline);
      window.removeEventListener(OUTBOX_CHANGED_EVENT, onOutboxChanged);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (outboxTimer !== null) {
      clearTimeout(outboxTimer);
      outboxTimer = null;
    }
    if (pendingTimer !== null) {
      clearInterval(pendingTimer);
      pendingTimer = null;
    }
    if (pullTimer !== null) {
      clearInterval(pullTimer);
      pullTimer = null;
    }
    stopRealtime();
  } catch {
    // Ignore cleanup errors.
  }
}

export async function syncNow(): Promise<SyncNowResult> {
  if (!isOnline()) return { ok: false, error: 'You are offline.' };
  try {
    const result = await processOutboxOnce({ ignoreBackoff: true });
    try {
      await pullAll();
    } catch {
      // Pull is best-effort; outbox results are what matter here.
    }
    if (result.stoppedByError) {
      return { ok: false, error: getEngineState().lastError ?? 'Some items could not be synced.' };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errorMessage(err) || 'Sync failed.' };
  }
}
