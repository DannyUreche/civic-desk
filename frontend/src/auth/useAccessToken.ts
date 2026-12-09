import { useAuth } from 'react-oidc-context'

/** The current access token; pages using it are behind RequireRole, so it is normally present. */
export function useAccessToken(): string {
  return useAuth().user?.access_token ?? ''
}
