import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

interface SwExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}

interface SwPushEvent extends SwExtendableEvent {
  data: {
    json(): unknown;
    text(): string;
  } | null;
}

interface SwNotificationLike {
  data?: { url?: string };
  close(): void;
}

interface SwNotificationClickEvent extends SwExtendableEvent {
  notification: SwNotificationLike;
}

interface SwWindowClient {
  url: string;
  focus(): Promise<SwWindowClient>;
  navigate?(url: string): Promise<SwWindowClient | null>;
}

interface SwRegistration {
  showNotification(title: string, options?: NotificationOptions): Promise<void>;
}

interface SwGlobalScope {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
  registration: SwRegistration;
  location: { origin: string };
  clients: {
    matchAll(options?: { type?: string; includeUncontrolled?: boolean }): Promise<SwWindowClient[]>;
    openWindow(url: string): Promise<SwWindowClient | null>;
  };
  skipWaiting(): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
  addEventListener(type: 'push', listener: (event: SwPushEvent) => void): void;
  addEventListener(
    type: 'notificationclick',
    listener: (event: SwNotificationClickEvent) => void,
  ): void;
}

const sw = self as unknown as SwGlobalScope;

cleanupOutdatedCaches();
precacheAndRoute((self as unknown as SwGlobalScope).__WB_MANIFEST);
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));

sw.addEventListener('message', (event) => {
  if (event.data && typeof event.data === 'object' && 'type' in event.data) {
    if ((event.data as { type?: unknown }).type === 'SKIP_WAITING') {
      sw.skipWaiting();
    }
  }
});

// Ready for an optional self-hosted Web Push gateway (VAPID) to wake closed PWAs
sw.addEventListener('push', (event) => {
  let title = 'Unlisted';
  let body = 'Your list has new updates.';
  let url = '/';
  let tag = 'unlisted-push';

  if (event.data) {
    try {
      const parsed = event.data.json() as {
        title?: unknown;
        body?: unknown;
        url?: unknown;
        tag?: unknown;
      };
      if (typeof parsed.title === 'string' && parsed.title.trim()) title = parsed.title;
      if (typeof parsed.body === 'string' && parsed.body.trim()) body = parsed.body;
      if (typeof parsed.url === 'string' && parsed.url.trim()) url = parsed.url;
      if (typeof parsed.tag === 'string' && parsed.tag.trim()) tag = parsed.tag;
    } catch {
      const raw = event.data.text().trim();
      if (raw) body = raw;
    }
  }

  event.waitUntil(
    sw.registration.showNotification(title, {
      body,
      tag,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url },
    }),
  );
});

sw.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    typeof event.notification.data?.url === 'string'
      ? event.notification.data.url
      : '/';

  event.waitUntil(
    (async () => {
      const allClients = await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of allClients) {
        if (client.url.startsWith(sw.location.origin)) {
          await client.focus();
          return;
        }
      }
      await sw.clients.openWindow(targetUrl);
    })(),
  );
});
