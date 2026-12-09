/** Runtime configuration read from Vite env variables, with local-development defaults. */
export const config = {
  oidcAuthority: import.meta.env.VITE_OIDC_AUTHORITY ?? 'http://localhost:8180/realms/civicdesk',
  oidcClientId: import.meta.env.VITE_OIDC_CLIENT_ID ?? 'civicdesk-frontend',
  caseApiUrl: import.meta.env.VITE_CASE_API_URL ?? 'http://localhost:8081',
  documentApiUrl: import.meta.env.VITE_DOCUMENT_API_URL ?? 'http://localhost:8082',
  notificationApiUrl: import.meta.env.VITE_NOTIFICATION_API_URL ?? 'http://localhost:8083',
} as const
