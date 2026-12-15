import { test, expect, type Page } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

async function send(page: Page, message: string) {
  await page.getByPlaceholder('Message...').fill(message)
  await page.getByRole('button', { name: 'Send message' }).click()
}

test.describe('flashcards', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('quizzes the saved mistakes inside the answer bubble, and keeps the deck after a reload', async ({
    page,
  }) => {
    await send(page, '/quiz')
    const bubble = page.getByTestId('message-balloon-assistant')
    const deck = bubble.getByRole('region', { name: "Flashcards: This week's mistakes" })
    await expect(deck).toBeVisible()
    await expect(page.getByTestId('activity-row')).toHaveText('Fetched your mistakes')
    await expect(bubble.getByTestId('assistant-text')).toHaveText(
      '3 cards from your saved mistakes.'
    )

    const face = deck.getByTestId('flashcard-face')
    await expect(face).toContainText("I'm looking forward to ___ you on Friday.")
    await face.click()
    await expect(face).toContainText('seeing')
    await deck.getByRole('button', { name: 'Got it' }).click()
    await expect(deck.getByTestId('flashcards-progress')).toHaveText('Card 2 of 3')
    await expect(face).toContainText('She is ___ honest person.')

    await page.reload()
    await page.getByRole('button', { name: 'Toggle menu' }).click()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(page.getByTestId('flashcards-progress')).toHaveText('Card 1 of 3')
  })

  test('refuses to make flashcards without saved mistakes or pasted notes', async ({ page }) => {
    await send(page, '/flashcards')
    await expect(page.getByTestId('message-balloon-assistant')).toContainText(
      'I need your saved mistakes or notes to make flashcards.'
    )
    await expect(page.getByTestId('flashcards-card')).toHaveCount(0)
  })

  test('has no page-level horizontal scroll at 375 px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await send(page, '/quiz')
    await expect(page.getByTestId('flashcards-card')).toBeVisible()
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }))
    expect(widths.scroll).toBe(widths.client)
  })
})
