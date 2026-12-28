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
    await page.getByPlaceholder('Message corgi').fill('/chart rents 2022-2026')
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
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(page.getByRole('img', { name: 'Average monthly rent, one-bedroom' })).toBeVisible()
  })

  test('refuses a chart without fetched data or numbers from the user (Q4)', async ({ page }) => {
    await page.getByPlaceholder('Message corgi').fill('/chart')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByTestId('message-balloon-assistant').last()).toContainText(
      'I can only chart numbers from a search, a tool or your message.'
    )
    await expect(page.getByTestId('chart-card')).toHaveCount(0)
  })

  async function drawnScale(page: import('@playwright/test').Page) {
    const chart = page.getByRole('img', { name: 'Average monthly rent, one-bedroom' })
    await expect(chart).toBeVisible()
    return chart.evaluate((svg) => {
      const viewWidth = Number(svg.getAttribute('viewBox')?.split(' ')[2])
      const tick = svg.querySelector('[data-testid="chart-y-label"]')
      return {
        ratio: svg.getBoundingClientRect().width / viewWidth,
        tickPx: tick
          ? parseFloat(getComputedStyle(tick).fontSize) *
            (svg.getBoundingClientRect().width / viewWidth)
          : 0,
      }
    })
  }

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    test(`draws chart text at 12px in a ${viewport.width}px window`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await page.getByPlaceholder('Message corgi').fill('/chart rents 2022-2026')
      await page.getByRole('button', { name: 'Send message' }).click()
      const { ratio, tickPx } = await drawnScale(page)
      expect(ratio).toBeCloseTo(1, 2)
      expect(tickPx).toBeCloseTo(12, 1)
    })
  }

  test('redraws the chart at 12px when the window narrows', async ({ page }) => {
    await page.getByPlaceholder('Message corgi').fill('/chart rents 2022-2026')
    await page.getByRole('button', { name: 'Send message' }).click()
    await drawnScale(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(async () => (await drawnScale(page)).ratio).toBeCloseTo(1, 2)
    expect((await drawnScale(page)).tickPx).toBeCloseTo(12, 1)
  })
})
