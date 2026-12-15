import { test, expect } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

test.describe('tables', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('shows a full-width table card between the answer text, and keeps it after a reload', async ({
    page,
  }) => {
    await page.getByPlaceholder('Message...').fill('/table')
    await page.getByRole('button', { name: 'Send message' }).click()

    const table = page.getByRole('table', { name: /^Average monthly rent, one-bedroom\./ })
    await expect(table).toBeVisible()
    await expect(table.getByRole('row')).toHaveCount(7)
    await expect(table.getByRole('cell', { name: '152,000' })).toHaveCSS('text-align', 'right')
    await expect(table.getByRole('cell', { name: '4.5%' })).toBeVisible()

    const balloons = page.getByTestId('message-balloon-assistant')
    await expect(balloons).toHaveText(['Here are the rents.', 'Tokyo is the most expensive.'])
    const card = page.getByTestId('table-card')
    const cardBox = await card.boundingBox()
    const firstBalloon = await balloons.first().boundingBox()
    const lastBalloon = await balloons.last().boundingBox()
    expect(firstBalloon!.y).toBeLessThan(cardBox!.y)
    expect(cardBox!.y).toBeLessThan(lastBalloon!.y)

    await page.reload()
    await page.getByRole('button', { name: 'Toggle menu' }).click()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(page.getByTestId('table-card').getByRole('row')).toHaveCount(7)
  })
})
