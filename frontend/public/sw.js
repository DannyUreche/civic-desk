// CivicDesk service worker (ADR 0033). Keeps the app shell and the public catalogue available offline.
// Never caches a request that carries a token, or anything but GET: personal data stays out of the cache.
const VERSION = 'civicdesk-v1'
const SHELL = ['/', '/config.js', '/theme-init.js', '/favicon.svg', '/manifest.webmanifest']
const PUBLIC_API = ['/api/public/request-types', '/api/public/stats', '/api/public/open-data/requests.json']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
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

/** Hashed build files never change: the cache is enough once filled. */
async function cacheFirst(request) {
  const cache = await caches.open(VERSION)
  const cached = await cache.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) await cache.put(request, response.clone())
  return response
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || request.headers.has('Authorization')) return
  const url = new URL(request.url)

  if (url.origin === self.location.origin) {
    // Every page of the single-page app is the same index.html.
    if (request.mode === 'navigate') {
      event.respondWith(networkFirst(request, '/'))
    } else if (url.pathname.startsWith('/assets/')) {
      event.respondWith(cacheFirst(request))
    } else if (SHELL.includes(url.pathname)) {
      event.respondWith(networkFirst(request))
    }
    return
  }
  if (PUBLIC_API.some((path) => url.pathname === path || url.pathname.startsWith(`${path}/`))) {
    event.respondWith(networkFirst(request))
  }
})
