/// <reference lib="webworker" />
/**
 * Service worker for Front Page Club (replaces the T10 placeholder).
 *
 * - Workbox precaching of the app shell (self.__WB_MANIFEST is injected by
 *   vite-plugin-pwa injectManifest at build time — keep working!).
 * - cleanupOutdatedCaches + clientsClaim so updates take over promptly.
 * - push event → show notification { title, body, tag, data: { url } }
 *   (payload shape produced by the notify-owners Edge Function).
 * - notificationclick → focus an existing window client on the same URL or
 *   openWindow(url).
 * - message { type: 'SKIP_WAITING' } → self.skipWaiting().
 */
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { NetworkFirst } from 'workbox-strategies';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
clientsClaim();

// Runtime caching for same-origin assets (icons, images, fonts).
registerRoute(
  ({ url }) =>
    url.origin === self.location.origin &&
    /\.(png|jpg|jpeg|svg|gif|webp|woff2?|ttf|otf|ico)$/.test(url.pathname),
  new NetworkFirst({ cacheName: 'fpc-assets' }),
);

self.addEventListener('push', (event: PushEvent): void => {
  let data: { title?: string; body?: string; tag?: string; url?: string } | undefined;
  try {
    data = event.data
      ? (event.data.json() as {
          title?: string;
          body?: string;
          tag?: string;
          url?: string;
        })
      : undefined;
  } catch {
    data = undefined;
  }

  const title = data?.title ?? 'Front Page Club';
  const options: NotificationOptions = {
    body: data?.body ?? '',
    tag: data?.tag ?? 'alert',
    data: { url: data?.url ?? '/' },
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event: NotificationEvent): void => {
  event.notification.close();
  const notificationData = event.notification.data as
    | {
        url?: string;
      }
    | undefined;
  const url = notificationData?.url ?? '/';

  event.waitUntil(
    (async (): Promise<void> => {
      const target = new URL(url, self.location.origin).href;
      const clients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of clients) {
        if (client.url === target && 'focus' in client) {
          void (client as WindowClient).focus();
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});

self.addEventListener('message', (event: ExtendableMessageEvent): void => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});
