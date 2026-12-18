/**
 * Tiny external store for engine state (syncing flag + last error) so
 * `useSyncStatus` can subscribe via `useSyncExternalStore`. Kept free of
 * React imports so the engine and outbox can notify without pulling hooks in.
 */
export interface EngineState {
  syncing: boolean;
  lastError: string | null;
}

let state: EngineState = { syncing: false, lastError: null };
const listeners = new Set<() => void>();

/** Current engine state snapshot (stable reference until it changes). */
export function getEngineState(): EngineState {
  return state;
}

/** Merge a patch into the engine state. Call `notifyStatusChanged()` afterwards. */
export function setEngineState(patch: Partial<EngineState>): void {
  const next: EngineState = { ...state, ...patch };
  if (next.syncing === state.syncing && next.lastError === state.lastError) return;
  state = next;
}

/** Subscribe to engine-state changes (for `useSyncExternalStore`). */
export function subscribeStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Notify every subscribed component that engine state changed. */
export function notifyStatusChanged(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch {
      // A broken listener must never break the sync cycle.
    }
  }
}
