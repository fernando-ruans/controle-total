import { expect, test } from '@playwright/test'

async function cleanDemo(page: import('@playwright/test').Page) {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(page.getByText('Seu mês em uma página.')).toBeVisible()
}

test('dashboard, new transaction and ledger flow', async ({ page }) => {
  await cleanDemo(page)
  await expect(page.getByText('R$ 1.249,00')).toBeVisible()

  await page.getByRole('button', { name: 'Novo lançamento' }).first().click()
  await page.locator('#tx-amount').click()
  await page.locator('#tx-amount').pressSequentially('54321')
  await page.locator('#tx-description').fill('Compra E2E')
  await page.locator('#tx-category').selectOption('cat-food')
  await page.getByRole('button', { name: 'Adicionar lançamento' }).click()
  await expect(page.getByText('Lançamento adicionado.')).toBeVisible()

  await page.getByRole('link', { name: 'Lançamentos', exact: true }).click()
  await expect(page.locator('.tx-desc').filter({ hasText: 'Compra E2E' })).toBeVisible()
  await expect(page.getByText('R$ 543,21')).toBeVisible()
})

test.describe('mobile shell', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('month navigation and quick add are available', async ({ page }) => {
    await cleanDemo(page)
    await expect(page.locator('.mobile-month-bar .month-nav')).toBeVisible()
    await page.getByRole('button', { name: 'Mês anterior' }).click()
    await expect(page.locator('.mobile-month-bar .month-nav__label span')).toHaveText('novembro de 2026')
    await page.locator('.mobile-nav__add').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Novo lançamento' })).toBeVisible()
  })
})

test('panorama switches between year and all time', async ({ page }) => {
  await cleanDemo(page)
  await page.getByRole('link', { name: 'Panorama', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Panorama', exact: true })).toBeVisible()
  await expect(page.locator('.panorama-summary__balance > span')).toHaveText('Saldo do período')
  await expect(page.locator('.overview-row')).toHaveCount(12)
  await page.getByLabel('Período do panorama').selectOption('all')
  await expect(page.locator('.panorama-summary__balance p')).toContainText('Todo o período')
  await expect(page.locator('.overview-row').first()).toBeVisible()
})
