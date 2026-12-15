import { test, expect } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

test.describe('tables', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('shows the table card inside the answer bubble between its texts, and keeps it after a reload', async ({
    page,
  }) => {
    await page.getByPlaceholder('Message...').fill('/table')
    await page.getByRole('button', { name: 'Send message' }).click()

    const table = page.getByRole('table', { name: /^Average monthly rent, one-bedroom\./ })
    await expect(table).toBeVisible()
    await expect(table.getByRole('row')).toHaveCount(7)
    await expect(table.getByRole('cell', { name: '152,000' })).toHaveCSS('text-align', 'right')
    await expect(table.getByRole('cell', { name: '4.5%' })).toBeVisible()

    const bubble = page.getByTestId('message-balloon-assistant')
    await expect(bubble).toHaveCount(1)
    const texts = bubble.getByTestId('assistant-text')
    await expect(texts).toHaveText(['Here are the rents.', 'Tokyo is the most expensive.'])
    const cardBox = await bubble.getByTestId('table-card').boundingBox()
    expect((await texts.first().boundingBox())!.y).toBeLessThan(cardBox!.y)
    expect(cardBox!.y).toBeLessThan((await texts.last().boundingBox())!.y)

    await page.reload()
    await page.getByRole('button', { name: 'Toggle menu' }).click()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(page.getByTestId('table-card').getByRole('row')).toHaveCount(7)
  })
})
