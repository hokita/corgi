import { test, expect } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

test.describe('output modes', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  const chip = (page: import('@playwright/test').Page) =>
    page.getByRole('button', { name: /^Output mode:/ })

  test('a new chat starts on Tools and its answer has no badge', async ({ page }) => {
    await expect(chip(page)).toHaveText(/Tools/)
    await page.getByPlaceholder('Message...').fill('/table')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByTestId('table-card')).toBeVisible()
    await expect(page.getByTestId('mode-badge')).toHaveCount(0)
  })

  test('the chosen mode is kept per chat and badges its answers', async ({ page }) => {
    await chip(page).click()
    await page.getByRole('radio', { name: /OpenUI Lang/ }).click()
    await expect(chip(page)).toHaveText(/OpenUI Lang/)
    await page.getByPlaceholder('Message...').fill('/table')
    await page.getByRole('button', { name: 'Send message' }).click()
    const bubble = page.getByTestId('message-balloon-assistant')
    await expect(bubble.getByTestId('table-card')).toBeVisible()
    await expect(bubble.getByTestId('mode-badge')).toHaveText('OpenUI Lang')

    await page.getByRole('button', { name: 'New chat' }).click()
    await expect(chip(page)).toHaveText(/Tools/)

    await page.reload()
    await page.getByRole('button', { name: 'Toggle menu' }).click()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(chip(page)).toHaveText(/OpenUI Lang/)
    await expect(page.getByTestId('mode-badge')).toHaveText('OpenUI Lang')
  })
})
