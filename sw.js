const CACHE_NAME = 'aetheris-ajanda-static-v4';
const PRECACHE_URLS = [
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key !== CACHE_NAME) {
              return caches.delete(key);
            }
            return Promise.resolve();
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

function isStaticAssetRequest(request, url) {
  // Strictly same-origin only — NEVER touch Supabase or any external API
  if (url.origin !== self.location.origin) return false;
  if (url.hostname.includes('supabase.co') || url.hostname.includes('supabase.in')) return false;

  const p = url.pathname;
  // Never intercept API, auth, realtime, rest, storage, or dev/HMR endpoints
  if (
    p.startsWith('/api/') ||
    p.startsWith('/rest/') ||
    p.startsWith('/auth/') ||
    p.startsWith('/realtime/') ||
    p.startsWith('/storage/') ||
    p.startsWith('/@') ||
    p.startsWith('/src/') ||
    p.startsWith('/node_modules/')
  ) {
    return false;
  }

  // Only cache built static assets, icons, manifest, fonts, or HTML shell
  if (request.mode === 'navigate') return true;
  if (p.startsWith('/assets/') || p.startsWith('/icons/')) return true;
  return /\.(?:js|css|png|jpg|jpeg|webp|svg|ico|woff2?|webmanifest|json)$/i.test(p);
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  let url;
  try {
    url = new URL(event.request.url);
  } catch {
    return;
  }
  if (!isStaticAssetRequest(event.request, url)) return;

  // Network-first for static shell & assets so deployments propagate immediately,
  // with cache fallback when offline.
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const clone = response.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(event.request, clone))
            .catch(() => {});
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (event.request.mode === 'navigate') {
          const rootCached = await caches.match('/');
          if (rootCached) return rootCached;
        }
        return new Response('', { status: 503, statusText: 'Offline' });
      })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const dateIso = typeof data.dateIso === 'string' ? data.dateIso : '';
  const noteId = typeof data.noteId === 'string' ? data.noteId : '';
  const targetUrl =
    typeof data.url === 'string' && data.url
      ? data.url
      : dateIso
      ? `/?date=${encodeURIComponent(dateIso)}`
      : '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if ('focus' in client) {
            try {
              client.postMessage({
                type: 'OPEN_AGENDA_TARGET',
                dateIso,
                noteId,
              });
            } catch {
              // ignore postMessage errors
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
