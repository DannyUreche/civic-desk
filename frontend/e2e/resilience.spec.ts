import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import type { APIRequestContext } from '@playwright/test'
import { expect, fixture, test } from './support.ts'

/**
 * Resilience (ADR 0035): with RabbitMQ stopped, citizens still submit requests; nothing is lost. The outbox keeps the
 * events (ADR 0011), and once the broker is back every consumer gets each one exactly once: notification-service
 * notifies, document-service runs the pre-check. Stops a container, so it runs only with E2E_CHAOS=1.
 */
const KEYCLOAK = process.env.E2E_KEYCLOAK_URL ?? 'http://localhost:8180'
const CASE_API = process.env.E2E_CASE_API_URL ?? 'http://localhost:8081'
const DOCUMENT_API = process.env.E2E_DOCUMENT_API_URL ?? 'http://localhost:8082'
const NOTIFICATION_API = process.env.E2E_NOTIFICATION_API_URL ?? 'http://localhost:8083'
const REQUESTS = 3

const compose = (args: string) =>
  execSync(`docker compose ${args}`, { cwd: new URL('../..', import.meta.url), stdio: 'pipe', timeout: 180_000 })

async function token(request: APIRequestContext, username: string): Promise<string> {
  const response = await request.post(`${KEYCLOAK}/realms/civicdesk/protocol/openid-connect/token`, {
    form: { grant_type: 'password', client_id: 'civicdesk-dev-cli', username, password: process.env.E2E_PASSWORD ?? '' },
  })
  expect(response.ok()).toBe(true)
  return ((await response.json()) as { access_token: string }).access_token
}

/** Draft, identity card, submit: what the wizard does. */
async function submitTaxRequest(request: APIRequestContext, citizen: string): Promise<{ id: string; number: string }> {
  const headers = { Authorization: `Bearer ${citizen}` }
  const created = await request.post(`${CASE_API}/api/cases`, {
    headers,
    data: {
      requestTypeCode: 'TAX_CERTIFICATE',
      formData: { cnp: '1960101330019', address: 'Str. Testului 1, Suceava', purpose: 'BANK' },
    },
  })
  expect(created.status()).toBe(201)
  const { id } = (await created.json()) as { id: string }
  const uploaded = await request.post(`${DOCUMENT_API}/api/documents`, {
    headers,
    multipart: {
      caseId: id,
      documentType: 'ID_CARD',
      file: { name: 'buletin.png', mimeType: 'image/png', buffer: readFileSync(fixture('fictional-id-card.png')) },
    },
  })
  expect(uploaded.status()).toBe(201)
  const submitted = await request.post(`${CASE_API}/api/cases/${id}/submit`, { headers })
  expect(submitted.ok()).toBe(true)
  return { id, number: ((await submitted.json()) as { registrationNumber: string }).registrationNumber }
}

test.describe('resilience', () => {
  test.skip(process.env.E2E_CHAOS !== '1', 'stops RabbitMQ: set E2E_CHAOS=1 to run')
  test.setTimeout(300_000)

  test('requests submitted while RabbitMQ is down are delivered once it is back', async ({ request }) => {
    const citizen = await token(request, 'citizen.ion')
    const clerk = await token(request, 'clerk.taxe')

    compose('stop rabbitmq')
    let cases: { id: string; number: string }[]
    try {
      cases = []
      for (let i = 0; i < REQUESTS; i++) cases.push(await submitTaxRequest(request, citizen))
    } finally {
      compose('start rabbitmq')
    }

    // The consumers reconnect by themselves and the outbox publisher retries: every event arrives, once.
    await expect(async () => {
      const response = await request.get(`${NOTIFICATION_API}/api/notifications`, {
        headers: { Authorization: `Bearer ${citizen}` },
      })
      const notifications = (await response.json()) as { caseId: string; eventType: string }[]
      for (const c of cases) {
        expect(notifications.filter((n) => n.caseId === c.id && n.eventType === 'CASE_SUBMITTED'), c.number).toHaveLength(1)
      }
    }).toPass({ timeout: 180_000, intervals: [2_000, 5_000] })

    await expect(async () => {
      for (const c of cases) {
        const response = await request.get(`${DOCUMENT_API}/api/staff/documents/pre-check?caseId=${c.id}`, {
          headers: { Authorization: `Bearer ${clerk}` },
        })
        expect(((await response.json()) as { status: string }).status, c.number).not.toBe('PENDING')
      }
    }).toPass({ timeout: 120_000, intervals: [2_000, 5_000] })
  })
})
