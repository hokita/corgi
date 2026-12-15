import { test, expect } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

test.describe('charts', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('shows a line chart inside the answer bubble between its texts, with a table view, and keeps it after a reload', async ({
    page,
  }) => {
    await page.getByPlaceholder('Message...').fill('/chart rents 2022-2026')
    await page.getByRole('button', { name: 'Send message' }).click()

    const chart = page.getByRole('img', { name: 'Average monthly rent, one-bedroom' })
    await expect(chart).toBeVisible()
    await expect(page.getByRole('list', { name: 'Legend' }).getByRole('listitem')).toHaveText([
      'Tokyo',
      'Osaka',
    ])
    const bubble = page.getByTestId('message-balloon-assistant')
    await expect(bubble).toHaveCount(1)
    const texts = bubble.getByTestId('assistant-text')
    await expect(texts).toHaveText(['Here is how rents changed.', 'Tokyo rose fastest.'])
    const card = await bubble.getByTestId('chart-card').boundingBox()
    expect((await texts.first().boundingBox())!.y).toBeLessThan(card!.y)
    expect(card!.y).toBeLessThan((await texts.last().boundingBox())!.y)
    expect(card!.width).toBeLessThanOrEqual(page.viewportSize()!.width)

    await page.getByTestId('chart-hit').nth(4).click()
    await expect(page.getByTestId('chart-readout')).toHaveText(
      '2026: Tokyo 152,000 JPY · Osaka 98,000 JPY'
    )

    await page.getByRole('button', { name: 'Show table' }).click()
    await expect(page.getByRole('table').getByRole('row')).toHaveCount(6)

    await page.reload()
    await page.getByRole('button', { name: 'Toggle menu' }).click()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(page.getByRole('img', { name: 'Average monthly rent, one-bedroom' })).toBeVisible()
  })

  test('refuses a chart without fetched data or numbers from the user (Q4)', async ({ page }) => {
    await page.getByPlaceholder('Message...').fill('/chart')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByTestId('message-balloon-assistant').last()).toContainText(
      'I can only chart numbers from a search, a tool or your message.'
    )
    await expect(page.getByTestId('chart-card')).toHaveCount(0)
  })
})
