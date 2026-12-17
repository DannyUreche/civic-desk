import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { test as base, expect, type Page } from '@playwright/test'

/**
 * Playwright's test with one automatic check: no page may break the Content-Security-Policy of the nginx image
 * (a blocked script, style, image or request shows up as a console error).
 */
export const test = base.extend<{ contentSecurityPolicy: void }>({
  contentSecurityPolicy: [
    async ({ page }, use) => {
      const violations: string[] = []
      page.on('console', (message) => {
        if (message.type() === 'error' && /Content Security Policy/i.test(message.text())) violations.push(message.text())
      })
      await use()
      expect(violations, 'Content-Security-Policy violations').toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

type Messages = { [key: string]: string | Messages }

/** The Romanian UI texts, read from the app's own translation file instead of being copied here. */
const ro = JSON.parse(readFileSync(new URL('../src/i18n/ro.json', import.meta.url), 'utf-8')) as Messages

/** Translation lookup like i18next: t('wizard.submit'), t('payment.pay', { amount: '...' }). */
export function t(key: string, values: Record<string, string | number> = {}): string {
  let node: string | Messages = ro
  for (const part of key.split('.')) {
    if (typeof node === 'string' || !(part in node)) throw new Error(`Missing translation ${key}`)
    node = node[part]
  }
  if (typeof node !== 'string') throw new Error(`${key} is not a text`)
  return node.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values[name] ?? `{{${name}}}`))
}

export const fixture = (name: string) =>
  new URL(`../../services/document-service/tests/DocumentService.Api.Tests/Fixtures/${name}`, import.meta.url).pathname
    .replace(/^\/([A-Za-z]:)/, '$1')

/** Signs in through the real Keycloak login page. */
export async function login(page: Page, username: string) {
  const password = process.env.E2E_PASSWORD
  if (!password) throw new Error('Set E2E_PASSWORD (or DEMO_USER_PASSWORD in the repository .env)')
  await page.goto('/')
  await page.getByRole('button', { name: t('auth.login') }).click()
  await page.locator('#username').fill(username)
  await page.locator('#password').fill(password)
  await page.locator('#kc-login').click()
  // The first token request after Keycloak starts can be slow.
  await expect(page.getByRole('button', { name: t('auth.logout') })).toBeVisible({ timeout: 45_000 })
}

/**
 * Automated WCAG 2.2 AA checks (axe-core) on the current page. axe finds about a third of the
 * problems; the rest (keyboard order, meaningful texts) is covered by the tests' role-based queries.
 */
export async function expectAccessible(page: Page) {
  // Entrance animations (page-enter, pop-in) start transparent: checking contrast mid-fade reports text that is
  // fine once shown, and slow CI runners often land there. Wait for every finite animation; skeletons loop forever.
  // (A string: this file is type-checked without the DOM library.)
  await page.evaluate(`Promise.all(
    document.getAnimations()
      .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
      .map((a) => a.finished.catch(() => undefined)))`)
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  const problems = results.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help} -> ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`,
  )
  expect(problems, `accessibility violations on ${page.url()}`).toEqual([])
}
