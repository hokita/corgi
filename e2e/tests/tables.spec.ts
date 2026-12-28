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
    await page.getByPlaceholder('Message corgi').fill('/table')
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
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(page.getByTestId('table-card').getByRole('row')).toHaveCount(7)
  })

  test('a wide table scrolls inside its card at 390px and the page does not scroll sideways', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByPlaceholder('Message corgi').fill('/wide-table')
    await page.getByRole('button', { name: 'Send message' }).click()

    const card = page.getByTestId('table-card')
    await expect(card.getByRole('columnheader', { name: 'Prefecture' })).toBeAttached()
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }))
    expect(widths.scroll).toBe(widths.client)
    const box = await card.boundingBox()
    expect(box!.x + box!.width).toBeLessThanOrEqual(390)

    const scroller = card.locator('table').locator('..')
    const sizes = await scroller.evaluate((el) => ({
      scroll: el.scrollWidth,
      client: el.clientWidth,
    }))
    expect(sizes.scroll).toBeGreaterThan(sizes.client)
    await scroller.evaluate((el) => el.scrollTo({ left: el.scrollWidth }))
    await expect(card.getByRole('columnheader', { name: 'Prefecture' })).toBeInViewport()
  })
})
