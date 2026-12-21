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
  test.describe.configure({ mode: 'serial', timeout: 180_000 })
  test.use({ viewport: { width: 1280, height: 800 } })

  async function english(page: Page, theme: 'light' | 'dark' = 'light') {
    await page.evaluate((th) => {
      localStorage.setItem('civicdesk.language', 'en')
      localStorage.setItem('civicdesk.theme', th)
    }, theme)
  }

  /** Waits for the page to settle (skeletons gone, numbers counted up), then saves it. */
  async function snap(page: Page, name: string) {
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('.skeleton')).toHaveCount(0, { timeout: 45_000 })
    await page.waitForTimeout(1_500)
    await page.screenshot({ path: `${folder}${name}.png` })
  }

  async function shot(page: Page, path: string, name: string) {
    await page.goto(path)
    if (name === 'issue-map') await expect(page.locator('.leaflet-tile-loaded').nth(5)).toBeVisible({ timeout: 30_000 })
    await snap(page, name)
  }

  async function openFirst(page: Page, from: string, hrefPrefix: string) {
    await page.goto(from)
    const link = page.locator(`a[href^="${hrefPrefix}"]`).first()
    await expect(link).toBeVisible({ timeout: 30_000 })
    await link.click()
  }

  test('public pages', async ({ page }) => {
    await page.goto('/')
    await english(page)
    await shot(page, '/', 'home')
    await shot(page, '/issues', 'issue-map')
    await shot(page, '/transparency', 'transparency')
    await shot(page, '/dossiers', 'dossiers')

    // The assistant (keyword rules in the demo, which has no API key).
    await page.goto('/services')
    await page.getByLabel('Your situation').fill('I want to build a house on my land')
    await page.getByRole('button', { name: 'Ask the assistant' }).click()
    await expect(page.getByText('The services that fit best:')).toBeVisible({ timeout: 30_000 })
    await page.getByText('The services that fit best:').scrollIntoViewIfNeeded()
    await snap(page, 'assistant')

    // Ctrl+K: pages, actions and registration numbers.
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.keyboard.press('Control+k')
    await page.getByRole('combobox', { name: 'Search for a page or an action' }).fill('cert')
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${folder}command-palette.png` })
    await page.keyboard.press('Escape')

    await english(page, 'dark')
    await shot(page, '/', 'home-dark')
    await shot(page, '/issues', 'issue-map-dark')

    await english(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await shot(page, '/', 'mobile-home')
    await shot(page, '/services', 'mobile-services')
  })

  test('citizen', async ({ page }) => {
    await login(page, 'citizen.ion')
    await english(page)
    await shot(page, '/citizen', 'citizen')
    await shot(page, '/citizen/new/URBANISM_CERTIFICATE', 'wizard')
    await shot(page, '/appointments', 'appointments')
    await shot(page, '/notifications', 'notifications')

    // The job application the agent is checking.
    await openFirst(page, '/citizen', '/citizen/dossiers/')
    await snap(page, 'dossier-agent')

    // An approved request: its certificate, then the public check of that certificate.
    await page.goto('/citizen')
    await expect(page.locator('a[href^="/citizen/cases/"]').first()).toBeVisible({ timeout: 30_000 })
    const cases = await page.locator('a[href^="/citizen/cases/"]').evaluateAll((links) =>
      [...new Set(links.map((a) => a.getAttribute('href')))])
    let code: string | undefined
    for (const href of cases) {
      await page.goto(href!)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expect(page.locator('.skeleton')).toHaveCount(0, { timeout: 45_000 })
      const hint = page.getByText('Anyone can verify it with the code:')
      if (await hint.count()) {
        await snap(page, 'citizen-certificate')
        code = (await hint.locator('..').innerText()).match(/\b[A-Z0-9]{10,}\b/)?.[0]
        break
      }
    }
    expect(code, 'an approved request with a certificate').toBeTruthy()
    await shot(page, `/verify/${code}`, 'verify')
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

  test('head of department', async ({ page }) => {
    await login(page, 'head.urbanism')
    await english(page)
    await shot(page, '/analytics', 'analytics')
  })

  test('employer', async ({ page }) => {
    await login(page, 'employer.nordic')
    await english(page)
    await shot(page, '/employer', 'employer')
    await openFirst(page, '/employer', '/employer/dossiers/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const application = page.locator('a[href^="/employer/applications/"]').first()
    if (await application.count()) {
      await application.click()
      await snap(page, 'employer-application')
    }
  })

  test('administrator', async ({ page }) => {
    await login(page, 'admin')
    await english(page)
    await shot(page, '/admin', 'admin-request-types')
    await page.goto('/admin/audit')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await page.getByRole('button', { name: 'Check integrity' }).click()
    await expect(page.getByText(/The log is intact/)).toBeVisible({ timeout: 30_000 })
    await snap(page, 'audit')
  })
})
