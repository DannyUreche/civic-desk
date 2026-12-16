import { readFileSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests against a running CivicDesk (ADR 0017): by default the docker compose `app` profile
 * on http://localhost:5180 with Keycloak on :8180. They are not part of `npm test`.
 *
 *   docker compose --profile app up -d --build --wait
 *   npm run e2e
 */

// The demo users' password: E2E_PASSWORD, else DEMO_USER_PASSWORD from the repository .env.
function demoPassword(): string {
  if (process.env.E2E_PASSWORD) return process.env.E2E_PASSWORD
  try {
    const line = readFileSync(new URL('../.env', import.meta.url), 'utf-8')
      .split(/\r?\n/)
      .find((l) => l.startsWith('DEMO_USER_PASSWORD='))
    return line?.slice('DEMO_USER_PASSWORD='.length).trim() ?? ''
  } catch {
    return ''
  }
}
process.env.E2E_PASSWORD = demoPassword()

export default defineConfig({
  testDir: './e2e',
  // One journey builds on the previous step (citizen -> clerk -> citizen): run in order.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // github: one annotation per failed test on the run summary, readable without the full log.
  reporter: process.env.CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:5180',
    locale: 'ro-RO',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
