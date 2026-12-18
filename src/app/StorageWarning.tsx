import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

const DISMISS_KEY = 'fpc_storage_warning_dismissed';

/**
 * Asks the browser for persistent storage at startup; if it is not granted,
 * warns the user (dismissible) that offline data could be cleared.
 */
export function StorageWarning(): JSX.Element | null {
  const [show, setShow] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const run = async (): Promise<void> => {
      if (typeof navigator === 'undefined' || !navigator.storage?.persist) return;
      try {
        if (await navigator.storage.persisted()) return;
        const granted = await navigator.storage.persist();
        if (cancelled || granted) return;
        let dismissed = false;
        try {
          dismissed = window.localStorage.getItem(DISMISS_KEY) === '1';
        } catch {
          dismissed = false;
        }
        if (!dismissed) setShow(true);
      } catch {
        // Storage API not available — nothing to warn about in this browser.
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!show) return null;

  const dismiss = (): void => {
    setShow(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore quota / privacy mode errors
    }
  };

  return (
    <div
      role="status"
      className="fixed left-1/2 top-16 z-40 w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 rounded-xl border border-warning/40 bg-surface p-3 shadow-2xl"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
        <div className="flex-1">
          <p className="text-sm font-semibold text-fg">Storage may be cleared by the browser</p>
          <p className="mt-0.5 text-xs text-muted">
            This device couldn&apos;t lock in persistent storage. Install the app to your home
            screen and avoid clearing browser data so offline sales aren&apos;t lost.
          </p>
          <button
            type="button"
            onClick={dismiss}
            className="mt-2 min-h-tap rounded-lg border border-border px-3 text-xs font-semibold text-fg hover:bg-surface-2"
          >
            Got it
          </button>
        </div>
        <button
          type="button"
          aria-label="Dismiss storage warning"
          onClick={dismiss}
          className="-mr-1 -mt-1 flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:text-fg"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
