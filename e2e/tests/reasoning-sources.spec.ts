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

    const balloon = page.getByTestId('message-balloon-assistant')
    await expect(balloon.getByTestId('assistant-text')).toHaveText('Here is my considered answer.')
    const toggle = balloon.getByRole('button', { name: /^Thought for \d+s$/ })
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

    const chips = page.getByTestId('source-chips')
    await expect(chips.getByRole('link')).toHaveCount(2)
    await expect(chips.getByRole('link').first()).toHaveAttribute('target', '_blank')
    const widget = page.getByRole('region', { name: 'Google Search Suggestions' })
    await expect(widget).toBeVisible()
    await expect(page.locator('iframe')).toHaveCount(0)
    const chip = widget.getByRole('link', { name: 'tokyo rent 2026' })
    await expect(chip).toHaveAttribute('href', 'https://www.google.com/search?q=tokyo+rent+2026')
    await expect(chip).toHaveAttribute('target', '_blank')
    await expect(chip).toHaveAttribute('rel', 'noopener noreferrer')

    await page.reload()
    await page.getByRole('button', { name: 'Toggle menu' }).click()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(page.getByTestId('source-chips').getByRole('link')).toHaveCount(2)
    await expect(page.getByRole('region', { name: 'Google Search Suggestions' })).toHaveCount(0)
  })
})
