import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { Button, ConfirmDialog, useToast } from '@/components';
import { hasUnfinishedCart } from '@/features/sell';
import { APP_NAME } from '@/lib/env';
import {
  activateServiceWorkerUpdate,
  ensureServiceWorker,
  onNeedRefresh,
  onOfflineReady,
  wasNeedRefresh,
} from './swRegistration';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const INSTALL_DISMISS_KEY = 'fpc_install_hint_dismissed';

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const media =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return iosStandalone || media;
}

function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

/**
 * In-app PWA prompts:
 * - "New version available — Reload" (guards an unfinished cart with a confirm);
 * - toast when the app is ready to work offline;
 * - install hint: native prompt on Android/Chrome, or Share → Add to Home Screen on iOS.
 */
export function PwaPrompts(): JSX.Element {
  const { success } = useToast();
  const [needRefresh, setNeedRefresh] = useState(wasNeedRefresh());
  const [reloading, setReloading] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const offlineToastShown = useRef(false);
  const successRef = useRef(success);
  successRef.current = success;

  useEffect(() => {
    const offNeed = onNeedRefresh(() => setNeedRefresh(true));
    const offReady = onOfflineReady(() => {
      if (offlineToastShown.current) return;
      offlineToastShown.current = true;
      successRef.current(`${APP_NAME} is ready to work offline.`);
    });
    void ensureServiceWorker();

    const onBeforeInstall = (event: Event): void => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = (): void => setInstallEvent(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    let wasDismissed = false;
    try {
      wasDismissed = window.localStorage.getItem(INSTALL_DISMISS_KEY) === '1';
    } catch {
      wasDismissed = false;
    }
    setDismissed(wasDismissed);
    setShowIosHint(isIos() && !isStandalone() && !wasDismissed);

    return () => {
      offNeed();
      offReady();
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const applyUpdate = useCallback(async (): Promise<void> => {
    setReloading(true);
    try {
      const activated = await activateServiceWorkerUpdate();
      if (!activated) window.location.reload();
    } finally {
      setReloading(false);
    }
  }, []);

  const handleReloadClick = (): void => {
    if (hasUnfinishedCart()) {
      setConfirmOpen(true);
      return;
    }
    void applyUpdate();
  };

  const dismissInstall = (): void => {
    setDismissed(true);
    setShowIosHint(false);
    setInstallEvent(null);
    try {
      window.localStorage.setItem(INSTALL_DISMISS_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  const handleInstall = async (): Promise<void> => {
    if (!installEvent) return;
    try {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice.outcome === 'accepted') dismissInstall();
      else setInstallEvent(null);
    } catch {
      setInstallEvent(null);
    }
  };

  const showIos = showIosHint && !installEvent && !dismissed;
  const showInstallBanner = !dismissed && (installEvent !== null || showIos);

  return (
    <>
      {(needRefresh || showInstallBanner) && (
        <div className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex flex-col items-center gap-2 px-3 lg:bottom-4">
          {needRefresh && (
            <div
              role="status"
              className="pointer-events-auto flex w-full max-w-md flex-col gap-2 rounded-2xl border border-brand/50 bg-surface p-3 shadow-2xl sm:flex-row sm:items-center"
            >
              <RefreshCw
                className="hidden h-5 w-5 shrink-0 text-brand sm:block"
                aria-hidden="true"
              />
              <p className="flex-1 text-sm font-semibold text-fg">New version available — Reload</p>
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={() => setNeedRefresh(false)}>
                  Later
                </Button>
                <Button size="sm" onClick={handleReloadClick} loading={reloading}>
                  Reload
                </Button>
              </div>
            </div>
          )}

          {showInstallBanner && (
            <div
              role="status"
              className="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl border border-border bg-surface p-3 shadow-2xl"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/15 text-brand">
                <Download className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                {installEvent ? (
                  <>
                    <p className="text-sm font-semibold text-fg">Install {APP_NAME}</p>
                    <p className="text-xs text-muted">
                      Add it to your home screen for full-screen, offline-ready selling.
                    </p>
                    <div className="mt-2 flex gap-2">
                      <Button size="sm" onClick={() => void handleInstall()}>
                        Install app
                      </Button>
                      <Button size="sm" variant="ghost" onClick={dismissInstall}>
                        Not now
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-semibold text-fg">Install on iPhone / iPad</p>
                    <p className="text-xs text-muted">
                      Tap the Share button, then choose{' '}
                      <span className="font-semibold">Add to Home Screen</span> to install{' '}
                      {APP_NAME}.
                    </p>
                    <div className="mt-2">
                      <Button size="sm" variant="ghost" onClick={dismissInstall}>
                        Got it
                      </Button>
                    </div>
                  </>
                )}
              </div>
              <button
                type="button"
                aria-label="Dismiss install hint"
                onClick={dismissInstall}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:text-fg"
              >
                ✕
              </button>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={async () => {
          setConfirmOpen(false);
          await applyUpdate();
        }}
        title="Reload with an unfinished cart?"
        description="You have items in your cart or held carts. Reloading to the new version will clear the cart. Finish or hold it first if you need it."
        confirmLabel="Reload anyway"
        cancelLabel="Stay on this version"
        destructive
        requireExplicit
      />
    </>
  );
}
