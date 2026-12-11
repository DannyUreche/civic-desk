import { expect, test } from '@playwright/test'
import { expectAccessible, fixture, login, t } from './support.ts'

/**
 * Dossiers (ADR 0018): an employer publishes a hiring file from the template, a citizen starts an
 * application and the agent checks the first upload at once.
 */
test.describe.configure({ mode: 'serial' })

const dossier = { path: '', title: `Operator call-center ${Date.now()}` }

test('an employer publishes a hiring dossier', async ({ page }) => {
  await login(page, 'employer.nordic')
  await page.goto('/employer/dossiers/new')

  await expect(page.getByRole('heading', { level: 1, name: t('employer.newTitle') })).toBeVisible()
  await page.getByLabel(t('employer.field.organization')).fill('Nordic Services SRL (fictiv)')
  await page.getByLabel(t('employer.field.title')).fill(dossier.title)
  await expectAccessible(page)
  await page.getByRole('button', { name: t('employer.publish') }).click()

  await expect(page.getByRole('heading', { level: 1, name: dossier.title })).toBeVisible()
  await expect(page.getByText(t('employer.status.PUBLISHED'))).toBeVisible()
  dossier.path = (await page.getByRole('link', { name: /\/dossiers\/D-/ }).getAttribute('href')) ?? ''
  expect(dossier.path).toMatch(/^\/dossiers\/D-[A-Z0-9]{6}$/)
  await expectAccessible(page)
})

test('a citizen applies and the agent checks the first document', async ({ page }) => {
  await login(page, 'citizen.ion')
  await page.goto('/dossiers')
  await page.getByRole('link', { name: dossier.title }).click()
  await expect(page.getByRole('heading', { level: 1, name: dossier.title })).toBeVisible()
  await expectAccessible(page)

  await page.getByRole('button', { name: t('dossiers.apply') }).click()
  await expect(page.getByRole('heading', { name: t('application.agentTitle') })).toBeVisible()
  await expect(page.getByText(t('application.agentStart'))).toBeVisible()

  // The first requirement of the template is the identity card.
  await page.locator('input[type="file"]').first().setInputFiles(fixture('fictional-id-card.png'))
  await expect(page.getByRole('button', { name: 'fictional-id-card.png' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(t('application.agentStart'))).toBeHidden()
  // Four required documents are still missing, so sending is not possible yet.
  await expect(page.getByRole('button', { name: t('application.submit') })).toBeDisabled()
  await expectAccessible(page)
})
