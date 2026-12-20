/** Where the browser is now: sent as the OIDC state, so the login can come back here. */
export function currentPath(): string {
  return window.location.pathname + window.location.search + window.location.hash
}

/**
 * The page to show after the login: the path saved in the OIDC state when the login started, if it is a page of
 * this site. Anything else (another origin, "//host", "/\host", no state) goes to the home page, and so does a path
 * that resolves to "//host" ("/.//host", "/a/..//host"), which the browser would read as another site's address.
 */
export function returnPath(state: unknown, origin: string = window.location.origin): string {
  if (typeof state !== 'string' || !state.startsWith('/')) return '/'
  try {
    const url = new URL(state, origin)
    return url.origin === origin && !url.pathname.startsWith('//') ? url.pathname + url.search + url.hash : '/'
  } catch {
    return '/'
  }
}
