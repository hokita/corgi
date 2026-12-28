import { test, expect } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

test.describe('activity and notices', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('shows a web search activity before the answer and keeps it after a reload', async ({
    page,
  }) => {
    await page.getByPlaceholder('Message corgi').fill('/search rent prices')
    await page.getByRole('button', { name: 'Send message' }).click()

    await expect(page.getByTestId('activity-row')).toHaveText('Searching the web…')
    await expect(page.getByTestId('activity-row')).toHaveText('Searched the web')
    const balloon = page.getByTestId('message-balloon-assistant')
    await expect(balloon.getByTestId('assistant-text')).toHaveText(
      'Here is what I found on the web.'
    )
    await expect(balloon.getByTestId('activity-row')).toHaveText('Searched the web')

    await page.reload()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(page.getByTestId('activity-row')).toHaveText('Searched the web')
  })

  test('shows the truncation notice inside the bubble, after the text', async ({ page }) => {
    await page.getByPlaceholder('Message corgi').fill('/truncate please')
    await page.getByRole('button', { name: 'Send message' }).click()

    const bubble = page.getByTestId('message-balloon-assistant')
    await expect(bubble.getByTestId('assistant-text')).toHaveText('This reply was cut short')
    await expect(bubble.getByTestId('notice')).toHaveText(
      'Response truncated — output token limit reached.'
    )
    await expect(
      bubble.getByTestId('notice').locator('svg[data-icon="triangle-exclamation"]')
    ).toBeVisible()
  })
})
