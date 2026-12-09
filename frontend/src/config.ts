/** Settings a container can change without a rebuild: written to /config.js by nginx at start-up. */
interface RuntimeConfig {
  oidcAuthority?: string
  oidcClientId?: string
  caseApiUrl?: string
  documentApiUrl?: string
  notificationApiUrl?: string
}

declare global {
  interface Window {
    __CIVICDESK_CONFIG__?: RuntimeConfig
  }
}

const runtime: RuntimeConfig = (typeof window !== 'undefined' && window.__CIVICDESK_CONFIG__) || {}

/** An empty value (unset container variable) falls back to the build-time setting. */
function pick(runtimeValue: string | undefined, buildValue: string | undefined, fallback: string): string {
  return runtimeValue || buildValue || fallback
}

/**
 * Configuration: runtime values from /config.js (container), then Vite env variables (build time),
 * then local-development defaults.
 */
export const config = {
  oidcAuthority: pick(runtime.oidcAuthority, import.meta.env.VITE_OIDC_AUTHORITY, 'http://localhost:8180/realms/civicdesk'),
  oidcClientId: pick(runtime.oidcClientId, import.meta.env.VITE_OIDC_CLIENT_ID, 'civicdesk-frontend'),
  caseApiUrl: pick(runtime.caseApiUrl, import.meta.env.VITE_CASE_API_URL, 'http://localhost:8081'),
  documentApiUrl: pick(runtime.documentApiUrl, import.meta.env.VITE_DOCUMENT_API_URL, 'http://localhost:8082'),
  notificationApiUrl: pick(runtime.notificationApiUrl, import.meta.env.VITE_NOTIFICATION_API_URL, 'http://localhost:8083'),
} as const
