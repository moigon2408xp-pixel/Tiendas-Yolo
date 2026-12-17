/**
 * ============================================================================
 * TIENDAS YOLO® — SERVICE WORKER RESILIENTE (PWA & OFFLINE-READY)
 * ============================================================================
 */

const CACHE_NAME = 'tiendas-yolo-cache-v26';
const STATIC_ASSETS = [
  './',
  './index.html',
  './admin.html',
  './styles.css',
  './app.js',
  './admin.js',
  './manifest.webmanifest',
  './manifest-admin.webmanifest',
  './manifest.json',
  './logo-yolo.png',
  './favicon.png',
  './icon-192.png',
  './icon-192-maskable.png',
  './icon-512.png',
  './icon-512-maskable.png',
  './screenshot-desktop.png',
  './screenshot-mobile.png',
  './spider-gel-negro.jpg',
  './spider-gel-blanco.jpg',
  './spider-gel-oro.jpg',
  './spider-gel-plata.jpg'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      // Usar Promise.allSettled para que si algún recurso no existe, NO aborte la instalación de la PWA
      const cachePromises = STATIC_ASSETS.map(url => 
        cache.add(url).catch(err => {
          console.warn(`[SW] Opcional no precacheado: ${url}`, err);
        })
      );
      await Promise.allSettled(cachePromises);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  // Ignorar métodos no GET y llamadas a APIs externas (Google Sheets, WhatsApp, etc.)
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.location.origin)) {
    return;
  }

  const reqPath = new URL(event.request.url).pathname.toLowerCase();
  const isCodeOrHtml = event.request.mode === 'navigate' ||
    reqPath.endsWith('/') ||
    reqPath.endsWith('.html') ||
    reqPath.endsWith('.js') ||
    reqPath.endsWith('.css') ||
    reqPath.endsWith('.webmanifest') ||
    reqPath.endsWith('manifest.json');

  // Network-First para HTML/JS/CSS: garantiza ver cada actualización al instante en la primera recarga
  if (isCodeOrHtml) {
    event.respondWith(
      fetch(event.request).then(networkResponse => {
        if (networkResponse && networkResponse.status === 200) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
        }
        return networkResponse;
      }).catch(() => {
        return caches.match(event.request).then(r => r || (event.request.mode === 'navigate' ? caches.match('./index.html') : undefined));
      })
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(cachedResponse => {
      if (cachedResponse) {
        fetch(event.request).then(networkResponse => {
          if (networkResponse && networkResponse.status === 200) {
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, networkResponse));
          }
        }).catch(() => {});
        return cachedResponse;
      }
      return fetch(event.request).then(networkResponse => {
        if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic') {
          return networkResponse;
        }
        const responseToCache = networkResponse.clone();
        caches.open(CACHE_NAME).then(cache => {
          cache.put(event.request, responseToCache);
        });
        return networkResponse;
      });
    }).catch(() => {
      if (event.request.mode === 'navigate') {
        return caches.match('./index.html');
      }
    })
  );
});
