import { test, expect } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

test.describe('reasoning and sources', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('shows a collapsed thinking row that expands to the summary', async ({ page }) => {
    await page.getByPlaceholder('Message...').fill('/think')
    await page.getByRole('button', { name: 'Send message' }).click()

    await expect(page.getByTestId('message-balloon-assistant')).toHaveText(
      'Here is my considered answer.'
    )
    const toggle = page.getByRole('button', { name: /^Thought for \d+s$/ })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
    await expect(page.getByText('I compare the options')).toBeVisible()

    await page.reload()
    await page.getByRole('button', { name: 'Toggle menu' }).click()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(page.getByRole('button', { name: /^Thought for \d+s$/ })).toBeVisible()
  })

  test('shows source chips and Search Suggestions live, and chips without the widget after a reload', async ({
    page,
  }) => {
    await page.getByPlaceholder('Message...').fill('/grounded')
    await page.getByRole('button', { name: 'Send message' }).click()

    const sources = page.getByTestId('sources')
    await expect(sources.getByRole('link')).toHaveCount(2)
    await expect(sources.getByRole('link').first()).toHaveAttribute('target', '_blank')
    await expect(page.getByTitle('Google Search Suggestions')).toBeVisible()

    await page.reload()
    await page.getByRole('button', { name: 'Toggle menu' }).click()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(page.getByTestId('sources').getByRole('link')).toHaveCount(2)
    await expect(page.getByTitle('Google Search Suggestions')).toHaveCount(0)
  })
})
