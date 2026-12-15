import { test, expect } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

test.describe('thinking indicator', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('shows Thinking… while the reply is empty, across a silent tool step, until the text arrives', async ({
    page,
  }) => {
    await page.getByPlaceholder('Message...').fill('/ponder Explain what cpu is')
    await page.getByRole('button', { name: 'Send message' }).click()

    const thinking = page.getByRole('status').filter({ hasText: 'Thinking…' })
    await expect(thinking).toBeVisible()
    await expect(page.getByRole('button', { name: 'Stop response' })).toBeVisible()
    await page.waitForTimeout(2000)
    await expect(thinking).toBeVisible()
    await expect(page.getByTestId('message-balloon-assistant')).toHaveCount(0)

    await expect(page.getByTestId('message-balloon-assistant')).toHaveText(
      'Here is my answer after pondering.'
    )
    await expect(thinking).toHaveCount(0)
  })

  test('disappears when the user stops before any content', async ({ page }) => {
    await page.getByPlaceholder('Message...').fill('/ponder Explain what cpu is')
    await page.getByRole('button', { name: 'Send message' }).click()

    const thinking = page.getByRole('status').filter({ hasText: 'Thinking…' })
    await expect(thinking).toBeVisible()
    await page.getByRole('button', { name: 'Stop response' }).click()

    await expect(page.getByRole('button', { name: 'Send message' })).toBeVisible()
    await expect(thinking).toHaveCount(0)
  })

  test('does not spin when the user prefers reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.getByPlaceholder('Message...').fill('/ponder Explain what cpu is')
    await page.getByRole('button', { name: 'Send message' }).click()

    const spinner = page.getByRole('status').filter({ hasText: 'Thinking…' }).locator('svg')
    await expect(spinner).toBeVisible()
    await expect
      .poll(() => spinner.evaluate((el) => getComputedStyle(el).animationIterationCount))
      .toBe('1')
  })
})
