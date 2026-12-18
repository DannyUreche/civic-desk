/**
 * Registers the service worker (ADR 0033) in production builds only: in development Vite serves modules that must
 * never be cached, and tests run without one.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Without it the app works as before, only not offline.
    })
  })
}
