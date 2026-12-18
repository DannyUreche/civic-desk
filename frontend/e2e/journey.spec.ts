import { expect, expectAccessible, fixture, login, t, test } from './support.ts'

/**
 * The main story of CivicDesk, through the real services: a citizen files a request, a clerk approves
 * it, the citizen downloads the certificate, and anyone can check the certificate and the status.
 */
test.describe.configure({ mode: 'serial' })

const request = { id: '', number: '', accessCode: '', certificateFile: '' }

test('a citizen files a tax certificate request', async ({ page }) => {
  await login(page, 'citizen.ion')
  await page.goto('/citizen/new/TAX_CERTIFICATE')

  // Step 1: the form, rendered from the request type's schema.
  await page.getByLabel(/^CNP/).fill('1960101330019')
  await page.getByLabel(/^Adresa de domiciliu/).fill('Str. Testului 1, Suceava')
  await page.getByLabel(/^Scopul certificatului/).selectOption('BANK')
  await expectAccessible(page)
  await page.getByRole('button', { name: t('wizard.saveAndContinue') }).click()

  // Step 2: the identity document (a fictional ID card that the OCR pre-check can read).
  await expect(page.getByRole('heading', { level: 2, name: t('wizard.steps.documents') })).toBeFocused()
  await page.locator('input[type="file"]').setInputFiles(fixture('fictional-id-card.png'))
  await expect(page.getByText('fictional-id-card.png').first()).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('button', { name: t('wizard.continue'), exact: true }).click()

  // Step 3 (only for paid services): simulated payment.
  const next = page.getByRole('heading', { level: 2 })
  await expect(next).toHaveText(new RegExp(`^(${t('wizard.steps.payment')}|${t('wizard.steps.review')})$`))
  if ((await next.textContent()) === t('wizard.steps.payment')) {
    await page.getByRole('button', { name: /^Plătește/ }).click()
    await page.getByRole('button', { name: t('wizard.continue'), exact: true }).click()
  }

  // Step 4: review and submit.
  await expect(page.getByRole('heading', { level: 2, name: t('wizard.steps.review') })).toBeVisible()
  await page.getByRole('button', { name: t('wizard.submit') }).click()

  await expect(page.getByRole('heading', { level: 1, name: t('wizard.submittedTitle') })).toBeFocused()
  const values = page.locator('dd')
  request.number = (await values.nth(0).textContent())?.trim() ?? ''
  request.accessCode = (await values.nth(1).textContent())?.trim() ?? ''
  expect(request.number).toMatch(/^CD-\d{4}-\d{6}$/)
  expect(request.accessCode).toMatch(/^[A-Z0-9]{8}$/)
  const href = await page.getByRole('link', { name: t('wizard.viewCase') }).getAttribute('href')
  request.id = href?.split('/').pop() ?? ''
  await expectAccessible(page)
})

test('a clerk of the tax department reviews the pre-check and approves', async ({ page }) => {
  await login(page, 'clerk.taxe')
  await page.goto('/back-office')
  await page.getByRole('link', { name: request.number }).click()

  await expect(page.getByRole('heading', { name: t('preCheck.title') })).toBeVisible()
  await expectAccessible(page)

  await page.getByRole('button', { name: t('backOffice.claim') }).click()
  await page.getByRole('radio', { name: t('backOffice.decide.APPROVE') }).check()
  await page.getByRole('button', { name: t('backOffice.saveDecision') }).click()
  await expect(page.getByText(t('status.APPROVED'), { exact: true }).first()).toBeVisible()
})

test('the citizen downloads the certificate and it verifies as genuine', async ({ page }, testInfo) => {
  // Waiting for the asynchronous certificate can take most of the default timeout on a cold stack.
  test.slow()
  await login(page, 'citizen.ion')
  await page.goto(`/citizen/cases/${request.id}`)

  // The certificate is issued asynchronously (case.approved -> document-service): reload until it is there.
  const download = page.getByRole('button', { name: t('certificate.download') })
  await expect(async () => {
    await page.reload()
    await expect(download).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 45_000 })
  await expectAccessible(page)

  const [file] = await Promise.all([page.waitForEvent('download'), download.click()])
  request.certificateFile = testInfo.outputPath('certificate.pdf')
  await file.saveAs(request.certificateFile)

  // The QR code's target: the public verification page, with the PDF hashed in the browser.
  await page.getByRole('link', { name: /^[A-Z0-9]{12}$/ }).click()
  await expect(page.getByRole('status').filter({ hasText: t('verify.valid') })).toBeVisible()
  await page.getByLabel(t('verify.fileLabel')).setInputFiles(request.certificateFile)
  await expect(page.getByText(t('verify.fileMatch'))).toBeVisible()
  await expectAccessible(page)
})

test('anyone can follow the request with its number and access code', async ({ page }) => {
  await page.goto('/track')
  await page.getByLabel(t('track.number')).fill(request.number)
  await page.getByLabel(t('track.code')).fill(request.accessCode)
  await page.getByRole('button', { name: t('track.submit') }).click()
  await expect(page.getByText(t('status.APPROVED'), { exact: true }).first()).toBeVisible()
  await expectAccessible(page)
})
