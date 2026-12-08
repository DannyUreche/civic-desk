/** Runtime configuration read from Vite env variables, with local-development defaults. */
export const config = {
  oidcAuthority: import.meta.env.VITE_OIDC_AUTHORITY ?? 'http://localhost:8180/realms/civicdesk',
  oidcClientId: import.meta.env.VITE_OIDC_CLIENT_ID ?? 'civicdesk-frontend',
  caseApiUrl: import.meta.env.VITE_CASE_API_URL ?? 'http://localhost:8081',
} as const
