import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import { expect, login, test } from './support.ts'

/**
 * Screenshots for the README (docs/screenshots). Not a test: run on demand against the seeded demo stack,
 * E2E_SCREENSHOTS=1 E2E_BASE_URL=http://localhost:8088 npx playwright test e2e/screenshots.spec.ts
 */
const run = process.env.E2E_SCREENSHOTS === '1'
const folder = fileURLToPath(new URL('../../docs/screenshots/', import.meta.url))

test.describe('screenshots', () => {
  test.skip(!run, 'Set E2E_SCREENSHOTS=1 to refresh the README screenshots')
  test.describe.configure({ mode: 'serial', timeout: 120_000 })
  test.use({ viewport: { width: 1280, height: 800 } })

  async function english(page: Page, theme: 'light' | 'dark' = 'light') {
    await page.evaluate((th) => {
      localStorage.setItem('civicdesk.language', 'en')
      localStorage.setItem('civicdesk.theme', th)
    }, theme)
  }

  async function shot(page: Page, path: string, name: string) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('.skeleton')).toHaveCount(0, { timeout: 45_000 })
    if (name === 'issue-map') await expect(page.locator('.leaflet-tile-loaded').nth(5)).toBeVisible({ timeout: 30_000 })
    await page.waitForTimeout(1_500) // count-up numbers, entry animations, map tiles
    await page.screenshot({ path: `${folder}${name}.png` })
  }

  test('public pages', async ({ page }) => {
    await page.goto('/')
    await english(page)
    await shot(page, '/', 'home')
    await shot(page, '/issues', 'issue-map')
    await shot(page, '/transparency', 'transparency')
    await english(page, 'dark')
    await shot(page, '/', 'home-dark')
  })

  test('citizen', async ({ page }) => {
    await login(page, 'citizen.ion')
    await english(page)
    await shot(page, '/citizen', 'citizen')
    await shot(page, '/appointments', 'appointments')
  })

  test('clerk', async ({ page }) => {
    await login(page, 'clerk.taxe')
    await english(page)
    await shot(page, '/back-office', 'back-office')
    // A request under review: the pre-check panel and the copilot.
    await page.getByRole('button', { name: 'My cases' }).click()
    await page.getByRole('link', { name: /^CD-/ }).first().click()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await shot(page, new URL(page.url()).pathname, 'back-office-case')
  })

})
