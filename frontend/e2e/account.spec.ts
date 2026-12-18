import { expect, expectAccessible, login, t, test } from './support.ts'

/** The citizen's data rights (ADR 0023). Only the panels are checked: erasing would delete a shared demo user. */
test('a citizen can download their data and sees what erasure deletes and keeps', async ({ page }) => {
  // The export calls all three services: on a freshly started stack the first calls are slow.
  test.slow()
  await login(page, 'citizen.maria')
  await page.goto('/account')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: t('myData.export') }).click()
  expect((await download).suggestedFilename()).toMatch(/^civicdesk-\d{4}-\d{2}-\d{2}\.json$/)

  await page.getByRole('button', { name: t('myData.erase') }).click()
  await expect(page.getByText(t('myData.kept'))).toBeVisible()
  await expect(page.getByRole('button', { name: t('myData.confirm') })).toBeDisabled()
  await expectAccessible(page)
})
