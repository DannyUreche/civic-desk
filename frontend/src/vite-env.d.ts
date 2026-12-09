/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_OIDC_AUTHORITY?: string
  readonly VITE_OIDC_CLIENT_ID?: string
  readonly VITE_CASE_API_URL?: string
  readonly VITE_DOCUMENT_API_URL?: string
  readonly VITE_NOTIFICATION_API_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
