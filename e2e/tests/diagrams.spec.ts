import { test, expect, type Page } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

async function send(page: Page, message: string) {
  await page.getByPlaceholder('Message...').fill(message)
  await page.getByRole('button', { name: 'Send message' }).click()
}

test.describe('diagrams', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('draws a flowchart inside the answer bubble, with a list view, and keeps it after a reload', async ({
    page,
  }) => {
    await send(page, '/diagram')
    const bubble = page.getByTestId('message-balloon-assistant')
    const image = bubble.getByRole('img', { name: 'Flowchart: When corgi may draw a chart' })
    await expect(image).toBeVisible()
    await expect(image.locator('[data-node]')).toHaveCount(8)
    await expect(bubble.getByTestId('assistant-text')).toHaveText([
      'Here is the flow.',
      'Charts need data first.',
    ])

    await bubble.getByRole('button', { name: 'Show as list' }).click()
    await expect(
      bubble.getByTestId('diagram-list').getByText('yes → Validate props').first()
    ).toBeVisible()

    await page.reload()
    await page.getByRole('button', { name: 'Toggle menu' }).click()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(
      page.getByRole('img', { name: 'Flowchart: When corgi may draw a chart' })
    ).toBeVisible()
  })

  test('draws a state diagram', async ({ page }) => {
    await send(page, '/state')
    const image = page.getByRole('img', { name: 'State diagram: Reply stream states' })
    await expect(image).toBeVisible()
    await expect(image.getByText('Interrupted')).toBeVisible()
    await expect(image.getByText('message.end')).toBeVisible()
  })

  test('switches between two conversations whose diagrams sit at the same position', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const flowchart = page.getByRole('img', { name: 'Flowchart: When corgi may draw a chart' })
    const states = page.getByRole('img', { name: 'State diagram: Reply stream states' })

    await send(page, '/diagram')
    await expect(flowchart).toBeVisible()
    await page.getByRole('button', { name: 'New chat', exact: true }).click()
    await send(page, '/state')
    await expect(states).toBeVisible()

    const rows = page.locator('[data-testid^="conversation-row-"]')
    for (const [row, shown, hidden] of [
      [1, flowchart, states],
      [0, states, flowchart],
      [1, flowchart, states],
    ] as const) {
      await page.getByRole('button', { name: 'Toggle menu' }).click()
      await rows.nth(row).click()
      await expect(shown).toBeVisible()
      await expect(hidden).toHaveCount(0)
    }
    await expect(flowchart.locator('[data-node]')).toHaveCount(8)
    expect(errors).toEqual([])
  })

  test('has no page-level horizontal scroll at 375 px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await send(page, '/diagram')
    await expect(page.getByRole('img', { name: /^Flowchart:/ })).toBeVisible()
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }))
    expect(widths.scroll).toBe(widths.client)
    const card = await page.getByTestId('diagram-card').boundingBox()
    expect(card!.x + card!.width).toBeLessThanOrEqual(375)
  })
})
