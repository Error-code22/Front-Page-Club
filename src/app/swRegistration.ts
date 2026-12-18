/**
 * Service worker registration + update events (vite-plugin-pwa prompt mode).
 * Registration is module-level so it runs once per page load, at app boot.
 */

type UpdateSW = (reloadPage?: boolean) => Promise<void>;

let started = false;
let updateSW: UpdateSW | null = null;
let needRefreshFlag = false;
let offlineReadyFired = false;
const needRefreshListeners = new Set<() => void>();
const offlineReadyListeners = new Set<() => void>();

export function wasNeedRefresh(): boolean {
  return needRefreshFlag;
}

export function wasOfflineReady(): boolean {
  return offlineReadyFired;
}

export function onNeedRefresh(fn: () => void): () => void {
  needRefreshListeners.add(fn);
  return () => {
    needRefreshListeners.delete(fn);
  };
}

export function onOfflineReady(fn: () => void): () => void {
  offlineReadyListeners.add(fn);
  return () => {
    offlineReadyListeners.delete(fn);
  };
}

/** Registers the service worker once (no-op in tests / when PWA is disabled). */
export async function ensureServiceWorker(): Promise<void> {
  if (started || typeof window === 'undefined') return;
  started = true;
  try {
    const mod = await import('virtual:pwa-register');
    updateSW = mod.registerSW({
      immediate: true,
      onNeedRefresh() {
        needRefreshFlag = true;
        needRefreshListeners.forEach((fn) => fn());
      },
      onOfflineReady() {
        offlineReadyFired = true;
        offlineReadyListeners.forEach((fn) => fn());
      },
      onRegisterError(error) {
        console.warn('Service worker registration failed:', error);
      },
    });
  } catch {
    started = false;
  }
}

/**
 * Activates the waiting service worker and reloads. Returns false if no
 * update handle is available (caller falls back to a hard reload).
 */
export async function activateServiceWorkerUpdate(): Promise<boolean> {
  if (!updateSW) return false;
  try {
    await updateSW(true);
    return true;
  } catch {
    return false;
  }
}
