/**
 * Push notifications for low-stock alerts.
 *
 * - "Enable notifications on this device" button: subscribes via the
 *   service worker (VAPID public key) and upserts the subscription into
 *   `push_subscriptions` (own row only, RLS-enforced).
 * - "Notify me about low stock" toggle updates `profiles.notify_low_stock`
 *   (own row), online only.
 * - Handles permission states, iOS "install to Home Screen first" and a
 *   missing VAPID key.
 *
 * Pure helpers are exported so they can be unit tested without mocking the
 * browser or the network.
 */
import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, useToast } from '@/components';
import { useAuth } from '@/auth';
import { env } from '@/lib/env';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';

export interface PushSubscriptionKeys {
  p256dh: string | null;
  auth: string | null;
}

// ---------- pure helpers ----------

export function permissionLabel(permission: NotificationPermission): string {
  switch (permission) {
    case 'granted':
      return 'Notifications are on';
    case 'denied':
      return 'Notifications are blocked';
    default:
      return 'Notifications not enabled yet';
  }
}

export function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent ?? '');
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches === true ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

/** True on iOS Safari when the app is not installed to the Home Screen. */
export function iOSRequiresInstall(): boolean {
  return isIosSafari() && !isStandalone();
}

/**
 * Convert a URL-safe base64 public key to the Uint8Array the Push API
 * expects for `applicationServerKey`.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

// ---------- push / profile logic ----------

export async function getExistingSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export async function subscribeToPush(vapidPublicKey: string): Promise<PushSubscription> {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
  });
}

export async function savePushSubscription(
  subscription: PushSubscription,
  userId: string,
): Promise<void> {
  const keys = (subscription as unknown as { keys: PushSubscriptionKeys | null }).keys;
  if (!keys) throw new Error('Push subscription has no keys.');
  const { error } = await supabase.from('push_subscriptions').upsert({
    user_id: userId,
    endpoint: subscription.endpoint,
    p256dh: keys.p256dh,
    auth_key: keys.auth,
    user_agent: typeof navigator === 'undefined' ? null : navigator.userAgent,
  });
  if (error) throw error;
}

export async function updateNotifyLowStock(userId: string, enabled: boolean): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ notify_low_stock: enabled })
    .eq('id', userId);
  if (error) throw error;
}

// ---------- component ----------

export function EnablePushNotifications(): JSX.Element {
  const { profile } = useAuth();
  const userId = profile?.userId ?? null;
  const toast = useToast();
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [subscribed, setSubscribed] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [notify, setNotify] = useState(profile?.notifyLowStock ?? false);
  const [savingNotify, setSavingNotify] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPermission(
      typeof Notification === 'undefined' ? 'default' : Notification.permission,
    );
    setNotify(profile?.notifyLowStock ?? false);
    void (async (): Promise<void> => {
      try {
        const existing = await getExistingSubscription();
        setSubscribed(!!existing);
      } catch {
        setSubscribed(false);
      }
    })();
  }, [profile]);

  const handleEnable = useCallback(async (): Promise<void> => {
    setError(null);
    if (!userId || !env.hasVapidKey) return;
    setEnabling(true);
    try {
      if (typeof Notification === 'undefined') {
        throw new Error('This browser does not support notifications.');
      }
      if (Notification.permission !== 'granted') {
        const result = await Notification.requestPermission();
        setPermission(result);
        if (result !== 'granted') {
          throw new Error('Notification permission was not granted.');
        }
      }
      const subscription = await subscribeToPush(env.vapidPublicKey);
      await savePushSubscription(subscription, userId);
      setSubscribed(true);
      toast.success('Notifications enabled on this device.');
    } catch (err) {
      const message = friendlyError(err, 'manager');
      setError(message);
      toast.error(message);
    } finally {
      setEnabling(false);
    }
  }, [userId, toast]);

  const handleNotifyChange = useCallback(
    async (next: boolean): Promise<void> => {
      if (!userId) return;
      if (typeof navigator === 'undefined' || !navigator.onLine) {
        toast.error("You're offline — this needs internet.");
        return;
      }
      setSavingNotify(true);
      try {
        await updateNotifyLowStock(userId, next);
        setNotify(next);
        toast.success(next ? 'Low-stock alerts on.' : 'Low-stock alerts off.');
      } catch (err) {
        const message = friendlyError(err, 'manager');
        setNotify(!next);
        setError(message);
        toast.error(message);
      } finally {
        setSavingNotify(false);
      }
    },
    [userId, toast],
  );

  const vapidMissing = !env.hasVapidKey;
  const iosNeedsInstall = iOSRequiresInstall();
  const canSubscribe = !vapidMissing && !iosNeedsInstall && permission !== 'denied';
  const offline = typeof navigator === 'undefined' || !navigator.onLine;

  const buttonLabel = subscribed
    ? 'Notifications enabled'
    : vapidMissing
      ? 'Setup needed: add VAPID key'
      : iosNeedsInstall
        ? 'Install to Home Screen first'
        : 'Enable notifications on this device';

  return (
    <section className="mt-8 border border-border rounded-xl bg-surface-2 p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        <h2 className="text-lg font-semibold text-fg">Notifications on this device</h2>
        <Badge
          color={
            permission === 'granted'
              ? 'green'
              : permission === 'denied'
                ? 'red'
                : 'amber'
          }
          size="sm"
        >
          {permissionLabel(permission)}
        </Badge>
      </div>

      {vapidMissing && (
        <div className="mb-4 p-3 rounded-lg bg-amber/5 border border-amber/20 text-sm text-amber">
          Setup needed: the owner must add the VAPID public key
          ({'VITE_VAPID_PUBLIC_KEY'}) and redeploy before device notifications work.
        </div>
      )}

      {iosNeedsInstall && (
        <div className="mb-4 p-3 rounded-lg bg-amber/5 border border-amber/20 text-sm text-amber">
          <p className="font-semibold mb-1">Add to Home Screen first</p>
          <p className="text-[13px] leading-relaxed">
            On iPhone/iPad, install this app to your Home Screen (Share → Add to
            Home Screen), then enable notifications here.
          </p>
        </div>
      )}

      {permission === 'denied' && (
        <div className="mb-4 p-3 rounded-lg bg-red/5 border border-red/20 text-sm text-red">
          Notifications are blocked in this browser. Unblock them in your
          browser's site settings for Front Page Club, then refresh.
        </div>
      )}

      <div className="flex flex-col gap-3 mb-4">
        <Button
          variant="primary"
          disabled={subscribed || enabling || !canSubscribe || !userId || offline}
          loading={enabling}
          onClick={handleEnable}
        >
          {buttonLabel}
        </Button>
        {error && <p className="text-xs text-red">{error}</p>}
      </div>

      {subscribed && (
        <div className="pt-4 border-t border-white/10 flex items-center gap-3">
          <input
            id="notify-low-stock"
            type="checkbox"
            checked={notify}
            onChange={(e) => void handleNotifyChange(e.target.checked)}
            disabled={savingNotify || offline || !userId}
            className="w-5 h-5 rounded border-border text-brand focus:ring-brand"
          />
          <label
            htmlFor="notify-low-stock"
            className="text-sm text-fg cursor-pointer select-none"
            title={offline ? "You're offline — this needs internet." : undefined}
          >
            Notify me about low stock
          </label>
          {savingNotify && <span className="text-xs text-muted">Saving…</span>}
          {offline && <span className="text-xs text-red">Offline — saving later</span>}
        </div>
      )}
    </section>
  );
}
