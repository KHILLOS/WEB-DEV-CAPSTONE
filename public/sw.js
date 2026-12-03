/* MED Health Locker service worker — production caching strategy:
   - Precache: the shell + always-needed artwork (curtain posters, ambient stills)
   - /api/*  → network-first (never serve stale data; fall back to cache offline)
   - Hashed /assets/* + media → cache-first; video files → stale-while-revalidate */
const VERSION = 'med-v1'
const PRECACHE = [
  '/',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/curtain_closed_desktop.jpg',
  '/curtain_closed_mobile.jpg',
  '/curtain_open_desktop.jpg',
  '/curtain_open_mobile.jpg',
  '/ambient_first_desktop.jpg',
  '/ambient_first_mobile.jpg',
]

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== location.origin) return

  if (url.pathname.startsWith('/api/')) {
    // network-first: fresh data wins; cache is only the offline fallback
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok && url.pathname === '/api/health') {
            const clone = res.clone()
            caches.open(VERSION).then((c) => c.put(event.request, clone))
          }
          return res
        })
        .catch(async () => (await caches.match(event.request)) || Response.error()),
    )
    return
  }

  if (/\.(mp4)$/.test(url.pathname)) {
    // videos: stale-while-revalidate (instant start, updates land next visit)
    event.respondWith(
      caches.open(VERSION).then(async (cache) => {
        const cached = await cache.match(event.request)
        const fetchPromise = fetch(event.request).then((res) => {
          if (res.ok) cache.put(event.request, res.clone())
          return res
        }).catch(() => cached)
        return cached || fetchPromise
      }),
    )
    return
  }

  if (/\.(js|css|jpe?g|png|svg|webmanifest|woff2?)$/.test(url.pathname) || url.pathname === '/') {
    event.respondWith(
      caches.match(event.request).then((cached) =>
        cached ||
        fetch(event.request).then((res) => {
          if (res.ok && !res.redirected) {
            const clone = res.clone()
            caches.open(VERSION).then((c) => c.put(event.request, clone))
          }
          return res
        }),
      ),
    )
  }
})
