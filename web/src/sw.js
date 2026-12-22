// Built by service-worker-plugin.ts, which fills in the version and file list.
const CACHE = 'basic365-__VERSION__';
const FILES = __FILES__;

// Module scripts are requested with an Origin header. If the server sends
// "Vary: Origin", they would never match the copy cached at install.
const MATCH = { ignoreVary: true };

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        // Keep the previous version too: a page opened just before the update
        // may still be loading its files.
        Promise.all(
          keys
            .filter((k) => k.startsWith('basic365-') && k !== CACHE)
            .slice(0, -1)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  const key = request.mode === 'navigate' ? '/' : request;
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(key, MATCH))
      .then((hit) => hit ?? caches.match(request, MATCH))
      .then((hit) => hit ?? fetch(request)),
  );
});

// Reminders from the server, for when the app is closed. If the app also shows
// one itself, the shared tag keeps it to a single notification.
self.addEventListener('push', (event) => {
  const { title, body, tag, path } = event.data.json();
  event.waitUntil(
    self.registration.showNotification(title, { body, tag, icon: '/icon-192.png', data: { path } }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(`/#${event.notification.data?.path ?? '/'}`, location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      const open = windows[0];
      if (!open) return self.clients.openWindow(url);
      await open.focus();
      open.postMessage({ open: event.notification.data?.path ?? '/' });
    }),
  );
});
