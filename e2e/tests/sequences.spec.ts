import { test, expect, type Page } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

async function send(page: Page, message: string) {
  await page.getByPlaceholder('Message...').fill(message)
  await page.getByRole('button', { name: 'Send message' }).click()
}

test.describe('sequence diagrams', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('draws a sequence diagram inside the answer bubble, with a list view, and keeps it after a reload', async ({
    page,
  }) => {
    await send(page, '/sequence')
    const bubble = page.getByTestId('message-balloon-assistant')
    const image = bubble.getByRole('img', { name: 'Sequence diagram: How a reply is streamed' })
    await expect(image).toBeVisible()
    await expect(image.locator('[data-participant]')).toHaveCount(4)
    await expect(image.locator('[data-message]')).toHaveCount(9)
    await expect(bubble.getByTestId('assistant-text')).toHaveText([
      'Here is the request flow.',
      'The backend saves the message once, at the end.',
    ])

    await bubble.getByRole('button', { name: 'Show as list' }).click()
    await expect(
      bubble.getByTestId('diagram-list').getByText('Browser → Backend: POST message')
    ).toBeVisible()

    await page.reload()
    await page.getByRole('button', { name: 'Toggle menu' }).click()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(
      page.getByRole('img', { name: 'Sequence diagram: How a reply is streamed' })
    ).toBeVisible()
  })

  test('has no page-level horizontal scroll at 375 px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await send(page, '/sequence')
    await expect(page.getByRole('img', { name: /^Sequence diagram:/ })).toBeVisible()
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }))
    expect(widths.scroll).toBe(widths.client)
    const card = await page.getByTestId('sequence-card').boundingBox()
    expect(card!.x + card!.width).toBeLessThanOrEqual(375)
  })
})
