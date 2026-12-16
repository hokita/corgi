import { test, expect, type Page } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

async function send(page: Page, message: string) {
  await page.getByPlaceholder('Message...').fill(message)
  await page.getByRole('button', { name: 'Send message' }).click()
}

async function reopenFirstConversation(page: Page) {
  await page.reload()
  await page.getByRole('button', { name: 'Toggle menu' }).click()
  await page.locator('[data-testid^="conversation-row-"]').first().click()
}

async function isBefore(page: Page, first: string, second: string): Promise<boolean> {
  return page.evaluate(
    ([a, b]) => {
      const x = document.querySelector(a)
      const y = document.querySelector(b)
      return !!x && !!y && (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    },
    [first, second]
  )
}

test.describe('ui parts inside the answer bubble', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('puts the table and both texts in one bubble, live and after a reload', async ({ page }) => {
    await send(page, '/table')
    const bubble = page.getByTestId('message-balloon-assistant')
    await expect(bubble.getByTestId('table-card')).toBeVisible()
    await expect(bubble).toHaveCount(1)
    await expect(bubble.getByTestId('assistant-text')).toHaveCount(2)
    await expect(page.getByTestId('reasoning-row')).toHaveCount(1)
    await expect(page.getByTestId('reasoning-row')).toHaveText(/^Thought for \d+s/)

    await reopenFirstConversation(page)
    await expect(bubble.getByTestId('table-card')).toBeVisible()
    await expect(bubble).toHaveCount(1)
    await expect(bubble.getByTestId('assistant-text')).toHaveText([
      'Here are the rents.',
      'Tokyo is the most expensive.',
    ])
  })

  test('splits a grounded chart turn at the sources, live and after a reload', async ({ page }) => {
    await send(page, '/grounded-chart')
    const bubbles = page.getByTestId('message-balloon-assistant')
    await expect(bubbles.nth(1).getByTestId('chart-card')).toBeVisible()
    await expect(bubbles).toHaveCount(2)
    await expect(bubbles.first().getByTestId('assistant-text')).toHaveText(
      'Rents rose in both cities, faster in Tokyo.'
    )
    await expect(bubbles.first().getByTestId('reasoning-row')).toHaveCount(1)
    await expect(bubbles.first().getByTestId('activity-row')).toHaveCount(1)
    await expect(bubbles.first().getByTestId('chart-card')).toHaveCount(0)
    await expect(bubbles.nth(1).getByTestId('assistant-text')).toHaveText('Tokyo rose fastest.')
    await expect(page.getByTestId('reasoning-row')).toHaveCount(1)
    await expect(page.getByTestId('activity-row')).toHaveCount(1)
    await expect(bubbles.nth(1).getByTestId('chart-readout')).toHaveText('Monthly rent (JPY)')
    await expect(page.getByRole('region', { name: 'Google Search Suggestions' })).toBeVisible()
    expect(
      await isBefore(page, '[data-testid="message-balloon-assistant"]', '[data-testid="sources"]')
    ).toBe(true)
    expect(
      await isBefore(
        page,
        '[aria-label="Google Search Suggestions"]',
        '[data-testid="message-balloon-assistant"] ~ [data-testid="message-balloon-assistant"]'
      )
    ).toBe(true)

    await reopenFirstConversation(page)
    await expect(bubbles.nth(1).getByTestId('chart-card')).toBeVisible()
    await expect(bubbles).toHaveCount(2)
    await expect(page.getByTestId('source-chips').getByRole('link')).toHaveCount(2)
    await expect(page.getByRole('region', { name: 'Google Search Suggestions' })).toHaveCount(0)
  })

  test('has no page-level horizontal scroll at 375 px with a table', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await send(page, '/table')
    const card = page.getByTestId('message-balloon-assistant').getByTestId('table-card')
    await expect(card).toBeVisible()
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }))
    expect(widths.scroll).toBe(widths.client)
    const box = await card.boundingBox()
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(375)
  })
})
