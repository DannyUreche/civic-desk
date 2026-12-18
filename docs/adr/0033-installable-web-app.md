# 0033. Installable web app (PWA)

- Status: accepted
- Date: 2026-12-18

## Context

Citizens use CivicDesk mostly on phones, often with a weak connection, and come back to the same few public pages:
the catalogue, request tracking and certificate verification. A native app is out of scope; a web app can be installed
and keep working offline for what does not need the server.

## Decision

- **Manifest and icons** (`public/manifest.webmanifest`, `public/icons/`): standalone display, the CivicDesk icon (also
  the new favicon), shortcuts to tracking, verification and services.
- **A hand-written service worker** (`public/sw.js`, no build plugin), registered in production builds only:
  navigations are network-first with the cached `index.html` as fallback, hashed `/assets/` are cache-first, and the
  shell files (`config.js`, `theme-init.js`) network-first. From the APIs only public, anonymous GETs are cached
  (catalogue, home figures, open data).
- **Nothing personal is cached**: the worker ignores every request with an `Authorization` header and every non-GET,
  so requests, documents and notifications never reach the cache, and signing out leaves nothing behind.
- **Offline is visible**: `OfflineBanner` says that saved public pages still open and that actions wait for the
  connection. nginx serves `sw.js` uncached so updates arrive on the next visit; a new cache version deletes the old.

## Consequences

- The catalogue and the public pages open offline once visited; tracking and verification still need the network to
  answer, but their pages load and explain.
- Changing `sw.js` behaviour requires bumping `VERSION`. Development (Vite) runs without the worker.
