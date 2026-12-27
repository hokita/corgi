import { test, expect } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

test.describe('chat', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('sends a message and shows the streamed reply', async ({ page }) => {
    await page.getByPlaceholder('Message...').fill('Hello from Playwright')
    await page.getByRole('button', { name: 'Send message' }).click()

    await expect(page.getByTestId('message-balloon-user')).toHaveText('Hello from Playwright')
    await expect(page.getByTestId('message-balloon-assistant')).toHaveText('This is a stub reply.')
  })

  test('persists the conversation across a reload', async ({ page }) => {
    await page.getByPlaceholder('Message...').fill('Hello from Playwright')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByTestId('message-balloon-assistant')).toHaveText('This is a stub reply.')

    await page.reload()
    await expect(page.getByText('Start a conversation')).toBeVisible()

    await page.getByRole('button', { name: 'Toggle menu' }).click()
    await page.locator('[data-testid^="conversation-row-"]').first().click()

    await expect(page.getByTestId('message-balloon-user')).toHaveText('Hello from Playwright')
    await expect(page.getByTestId('message-balloon-assistant')).toHaveText('This is a stub reply.')
  })

  test('marks a message as not sent when the request fails and retries it', async ({ page }) => {
    let sendFails = true
    await page.route(
      (url) => url.pathname === '/api/conversations',
      (route) =>
        sendFails && route.request().method() === 'POST'
          ? route.fulfill({ status: 500, body: '{}' })
          : route.fallback()
    )
    await page.getByPlaceholder('Message...').fill('Hello from Playwright')
    await page.getByRole('button', { name: 'Send message' }).click()

    await expect(page.getByTestId('message-balloon-user')).toHaveText('Hello from Playwright')
    await expect(page.getByRole('alert')).toContainText('Not sent')

    sendFails = false
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByTestId('message-balloon-assistant')).toHaveText('This is a stub reply.')
    await expect(page.getByTestId('message-balloon-user')).toHaveCount(1)
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('retrying a message the server stored before the connection dropped does not store it twice', async ({
    page,
  }) => {
    let dropResponse = true
    await page.route(
      (url) => url.pathname === '/api/conversations',
      async (route) => {
        if (!dropResponse || route.request().method() !== 'POST') return route.fallback()
        dropResponse = false
        await route.fetch()
        await route.abort('connectionreset')
      }
    )
    await page.getByPlaceholder('Message...').fill('Hello from Playwright')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByRole('alert')).toContainText('Not sent')

    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(page.getByTestId('message-balloon-assistant')).toHaveText('This is a stub reply.')
    await expect(page.getByTestId('message-balloon-user')).toHaveCount(1)
    await expect(page.getByRole('alert')).toHaveCount(0)

    await page.getByRole('button', { name: 'Toggle menu' }).click()
    await expect(page.locator('[data-testid^="conversation-row-"]')).toHaveCount(1)
  })
})
