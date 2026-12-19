/**
 * Pure helpers and browser/Supabase logic for push notifications and the
 * low-stock notification preference. Kept out of push.tsx so the component
 * file only exports a React component (fast-refresh friendly).
 */
import { supabase } from '@/lib/supabase';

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
