// Generated into dist/sw.js at build time; see the offline plugin in vite.config.ts.
const CACHE = 'chores-__VERSION__'
const FILES = __FILES__

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key)
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  const url = new URL(req.url)
  // The sync API must always reach the network.
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  if (req.mode === 'navigate') {
    // Fresh page when online, so updates arrive; the cached one when offline.
    event.respondWith(fetch(req).catch(() => caches.match('/index.html', { ignoreVary: true })))
    return
  }
  // Some hosts send `Vary: Origin`, which would make Vite's crossorigin script
  // requests miss the cache. Cached files are content-hashed, so Vary can't matter.
  event.respondWith(caches.match(req, { ignoreVary: true }).then((hit) => hit ?? fetch(req)))
})
