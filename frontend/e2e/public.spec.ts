import { expect, expectAccessible, t, test } from './support.ts'

test.describe('public pages (no account)', () => {
  for (const path of ['/', '/services', '/track', '/verify', '/issues']) {
    test(`${path} meets WCAG 2.2 AA (automated checks)`, async ({ page }) => {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expectAccessible(page)
    })
  }

  test('the catalog lists the services with their deadline and a link to apply', async ({ page }) => {
    await page.goto('/services')
    await expect(page.getByRole('heading', { level: 2, name: 'Certificat de atestare fiscală' })).toBeVisible()
    // Each link names its service for screen readers (the visible text is the same on every card).
    await expect(page.getByRole('link', { name: new RegExp(`^${t('services.start')}.*Certificat de atestare fiscală$`) })).toBeVisible()
  })

  test('tracking with a wrong access code does not reveal whether the request exists', async ({ page }) => {
    await page.goto('/track')
    await page.getByLabel(t('track.number')).fill('CD-2026-999999')
    await page.getByLabel(t('track.code')).fill('WRONG123')
    await page.getByRole('button', { name: t('track.submit') }).click()
    await expect(page.getByRole('alert')).toHaveText(t('track.notFound'))
  })

  test('an unknown certificate code is reported as not genuine', async ({ page }) => {
    await page.goto('/verify/AAAAAAAAAAAA')
    await expect(page.getByRole('alert')).toHaveText(t('verify.notFound'))
  })

  test('the page title follows the page and the language can be switched', async ({ page }) => {
    await page.goto('/track')
    await expect(page).toHaveTitle(`${t('track.title')} · CivicDesk`)
    await page.getByRole('button', { name: t('language.other') }).click()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page).toHaveTitle('Track a request · CivicDesk')
  })

  test('the skip link takes keyboard users straight to the content', async ({ page }) => {
    await page.goto('/services')
    await page.keyboard.press('Tab')
    const skip = page.getByRole('link', { name: t('app.skipToContent') })
    await expect(skip).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('main')).toBeFocused()
  })

  test('the dark theme is remembered and meets WCAG 2.2 AA too', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: t('theme.dark') }).click()
    await expect(page.locator('html')).toHaveClass(/dark/)
    for (const path of ['/', '/services', '/dossiers', '/track', '/issues']) {
      await page.goto(path)
      await expect(page.locator('html')).toHaveClass(/dark/)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expectAccessible(page)
    }
  })

  test('Ctrl+K finds pages and opens the tracking page for a registration number', async ({ page }) => {
    await page.goto('/')
    await page.keyboard.press('Control+k')
    const search = page.getByRole('combobox', { name: t('palette.search') })
    await expect(search).toBeFocused()
    await expectAccessible(page)
    await search.fill('angajari')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/dossiers$/)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

    // After a navigation the layout moves focus to main; open the palette once that has settled.
    await expect(async () => {
      await page.keyboard.press('Control+k')
      await expect(search).toBeFocused({ timeout: 1_000 })
    }).toPass()
    await search.fill('CD-2026-000123')
    await page.keyboard.press('Enter')
    await expect(page.getByLabel(t('track.number'))).toHaveValue('CD-2026-000123')
  })
})

