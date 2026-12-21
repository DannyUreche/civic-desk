// CivicDesk service worker (ADR 0033). Keeps the app shell and the public catalogue available offline.
// Never caches a request that carries a token, or anything but GET: personal data stays out of the cache.
const VERSION = 'civicdesk-v2'
// Hashed build files live apart, capped: each deploy brings new names, and the old ones would pile up otherwise.
const ASSETS = `${VERSION}-assets`
const MAX_ASSETS = 80
const SHELL = ['/', '/config.js', '/theme-init.js', '/favicon.svg', '/manifest.webmanifest']
const PUBLIC_API = ['/api/public/request-types', '/api/public/stats', '/api/public/open-data/requests.json']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION && key !== ASSETS).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

/** Fresh when online; the last good copy when not. */
async function networkFirst(request, cacheKey) {
  const cache = await caches.open(VERSION)
  try {
    const response = await fetch(request)
    if (response.ok) await cache.put(cacheKey ?? request, response.clone())
    return response
  } catch (error) {
    const cached = await cache.match(cacheKey ?? request)
    if (cached) return cached
    throw error
  }
}

/** Hashed build files never change: the cache is enough once filled. The oldest go first past the cap. */
async function cacheFirst(request) {
  const cache = await caches.open(ASSETS)
  const cached = await cache.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) {
    await cache.put(request, response.clone())
    const keys = await cache.keys()
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_ASSETS)).map((key) => cache.delete(key)))
  }
  return response
}

/** The public API path, also behind a same-origin prefix such as the demo's /case-api. */
function isPublicApi(pathname) {
  const at = pathname.indexOf('/api/public/')
  if (at < 0) return false
  const path = pathname.slice(at)
  return PUBLIC_API.some((api) => path === api || path.startsWith(`${api}/`))
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || request.headers.has('Authorization')) return
  const url = new URL(request.url)

  if (isPublicApi(url.pathname)) {
    event.respondWith(networkFirst(request))
    return
  }
  if (url.origin === self.location.origin) {
    // Every page of the single-page app is the same index.html.
    if (request.mode === 'navigate') {
      event.respondWith(networkFirst(request, '/'))
    } else if (url.pathname.startsWith('/assets/')) {
      event.respondWith(cacheFirst(request))
    } else if (SHELL.includes(url.pathname)) {
      event.respondWith(networkFirst(request))
    }
  }
})
