// Shared settings of the load tests (ADR 0021). Defaults: inside the compose network (profile loadtest).
import http from 'k6/http'

export const KEYCLOAK = __ENV.KEYCLOAK_URL || 'http://keycloak:8080/realms/civicdesk'
export const CASE_API = __ENV.CASE_API_URL || 'http://case-service:8081'
export const DOCUMENT_API = __ENV.DOCUMENT_API_URL || 'http://document-service:8082'
const PASSWORD = __ENV.DEMO_USER_PASSWORD

/**
 * Access tokens of the demo citizens (password grant of the local-testing client), fetched once in setup():
 * the test measures CivicDesk, not Keycloak, and many parallel logins to one account trip its brute-force guard.
 * Tokens live 5 minutes, longer than a run.
 */
export function citizenTokens() {
  if (!PASSWORD) throw new Error('Set DEMO_USER_PASSWORD')
  return ['citizen.ion', 'citizen.maria'].map((username) => {
    const res = http.post(
      `${KEYCLOAK}/protocol/openid-connect/token`,
      { grant_type: 'password', client_id: 'civicdesk-dev-cli', username, password: PASSWORD },
      { tags: { name: 'keycloak token' } },
    )
    if (res.status !== 200) throw new Error(`Token for ${username}: HTTP ${res.status}`)
    return res.json('access_token')
  })
}

export const json = (token) => ({ headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } })
