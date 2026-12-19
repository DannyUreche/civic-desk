import { WebStorageStateStore } from 'oidc-client-ts'
import type { AuthProviderProps } from 'react-oidc-context'
import { config } from '../config'
import { returnPath } from './returnPath'

/**
 * Authorization Code flow with PKCE against Keycloak.
 * oidc-client-ts generates the code verifier/challenge; no client secret exists in the browser.
 */
export const oidcConfig: AuthProviderProps = {
  authority: config.oidcAuthority,
  client_id: config.oidcClientId,
  redirect_uri: `${window.location.origin}/`,
  post_logout_redirect_uri: `${window.location.origin}/`,
  response_type: 'code',
  scope: 'openid profile email',
  // sessionStorage: tokens are dropped when the tab closes (smaller exposure than localStorage).
  userStore: new WebStorageStateStore({ store: window.sessionStorage }),
  automaticSilentRenew: true,
  // Back to the page that started the login (its path travels in the OIDC state), without ?code=...&state=...
  onSigninCallback: (user) => {
    window.history.replaceState({}, document.title, returnPath(user?.state))
    // The router follows popstate only: without it the page would not change with the URL.
    window.dispatchEvent(new PopStateEvent('popstate'))
  },
}
