/**
 * Public pages that ADR 0033 keeps usable offline. Every page is a lazy chunk, which the worker caches only when it is
 * fetched: these few kilobytes are fetched once the worker controls the page, so they open offline even when they
 * were not visited since a deploy renamed the chunks.
 */
const OFFLINE_PAGES: readonly (() => Promise<unknown>)[] = [
  () => import('./pages/ServicesCatalogPage'),
  () => import('./pages/TrackPage'),
  () => import('./pages/VerifyPage'),
]

/**
 * Registers the service worker (ADR 0033) in production builds only: in development Vite serves modules that must
 * never be cached, and tests run without one.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then(whenControlled)
      .then(() => whenIdle(fetchOfflinePages))
      .catch(() => {
        // Without it the app works as before, only not offline.
      })
  })
}

/** Resolves once a worker handles this page's requests: on the first visit, when the new worker claims it. */
function whenControlled(): Promise<void> {
  const { serviceWorker } = navigator
  if (serviceWorker.controller) return Promise.resolve()
  return new Promise((resolve) => serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }))
}

function whenIdle(run: () => void): void {
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 5_000 })
  else setTimeout(run, 1_000)
}

function fetchOfflinePages(): void {
  for (const load of OFFLINE_PAGES) {
    load().catch(() => {
      // Offline already: the page is fetched when it is visited instead.
    })
  }
}
