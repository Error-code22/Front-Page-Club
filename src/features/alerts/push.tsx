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
 * Pure helpers and browser/Supabase logic live in pushHelpers.ts.
 */
import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, useToast } from '@/components';
import { useAuth } from '@/auth';
import { env } from '@/lib/env';
import { friendlyError } from '@/lib/errors';
import {
  getExistingSubscription,
  iOSRequiresInstall,
  permissionLabel,
  savePushSubscription,
  subscribeToPush,
  updateNotifyLowStock,
} from './pushHelpers';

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
