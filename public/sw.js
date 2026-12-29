/* PoE 2 Appraiser service worker.
 * All URLs are resolved against self.registration.scope so the app works under a
 * GitHub Pages sub-path (e.g. /poe-2/). Bump VERSION to invalidate every cache.
 */
const VERSION = 'v1'
const SHELL_CACHE = `appraiser-shell-${VERSION}`
const DATA_CACHE = `appraiser-data-${VERSION}`
const ASSET_CACHE = `appraiser-assets-${VERSION}`
const FONT_CACHE = `appraiser-fonts-${VERSION}`
const KEEP = new Set([SHELL_CACHE, DATA_CACHE, ASSET_CACHE, FONT_CACHE])
const ASSET_CACHE_LIMIT = 120

const scopeUrl = new URL(self.registration.scope)
const scoped = (path) => new URL(path, scopeUrl).href
const START_URL = scoped('./')
const SHELL_URLS = [
  START_URL,
  scoped('manifest.webmanifest'),
  scoped('favicon.svg'),
  scoped('icons/icon.svg'),
  scoped('icons/icon-192.png'),
  scoped('icons/icon-512.png'),
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      // Individually so one missing optional file does not abort the install.
      Promise.all(SHELL_URLS.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined))),
    ),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(names.filter((n) => n.startsWith('appraiser-') && !KEEP.has(n)).map((n) => caches.delete(n)))
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})

/** Path relative to the scope, or null when the URL is outside it. */
function scopePath(url) {
  if (url.origin !== scopeUrl.origin || !url.pathname.startsWith(scopeUrl.pathname)) return null
  return url.pathname.slice(scopeUrl.pathname.length)
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)

  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(cacheFirst(req, FONT_CACHE))
    return
  }

  const path = scopePath(url)
  if (path === null) return // other origins / outside scope: browser default
  if (path === 'api' || path.startsWith('api/') || url.pathname.includes('/api/')) return // never cache

  if (req.mode === 'navigate') {
    event.respondWith(navigate(req))
    return
  }
  if (path.startsWith('assets/')) {
    event.respondWith(staleWhileRevalidate(req, ASSET_CACHE, event))
    return
  }
  if (url.pathname.endsWith('.json')) {
    event.respondWith(networkFirst(req, DATA_CACHE))
    return
  }
  if (SHELL_URLS.includes(url.href) || path.startsWith('icons/') || path.startsWith('art/')) {
    event.respondWith(staleWhileRevalidate(req, SHELL_CACHE, event))
  }
})

/** Cache key for data: ignore query strings (cache-busters) so offline lookup still hits. */
function dataKey(req) {
  const url = new URL(req.url)
  url.search = ''
  return url.href
}

async function navigate(req) {
  const cache = await caches.open(SHELL_CACHE)
  try {
    const res = await fetch(req)
    if (res.ok) cache.put(START_URL, res.clone())
    return res
  } catch {
    return (await cache.match(START_URL)) || (await cache.match(req)) || Response.error()
  }
}

async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName)
  const key = dataKey(req)
  try {
    const res = await fetch(req)
    if (res.ok) await cache.put(key, res.clone())
    return res
  } catch {
    const hit = await cache.match(key)
    if (hit) return hit
    throw new Error(`offline and ${key} not cached`)
  }
}

async function staleWhileRevalidate(req, cacheName, event) {
  const cache = await caches.open(cacheName)
  const hit = await cache.match(req)
  const update = fetch(req)
    .then(async (res) => {
      if (res.ok) {
        await cache.put(req, res.clone())
        if (cacheName === ASSET_CACHE) await trim(cache, ASSET_CACHE_LIMIT)
      }
      return res
    })
    .catch(() => undefined)
  if (hit) {
    event.waitUntil(update)
    return hit
  }
  return (await update) || Response.error()
}

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName)
  const hit = await cache.match(req)
  if (hit) return hit
  const res = await fetch(req)
  // Opaque (no-cors) font responses have status 0 but are still usable.
  if (res.ok || res.type === 'opaque') await cache.put(req, res.clone())
  return res
}

/** Hashed assets never change, so old builds pile up; drop the oldest entries. */
async function trim(cache, max) {
  const keys = await cache.keys()
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i])
}
