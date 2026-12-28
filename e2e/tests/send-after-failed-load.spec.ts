import { test, expect, type Page } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

async function send(page: Page, text: string) {
  await page.getByPlaceholder('Message corgi').fill(text)
  await page.getByRole('button', { name: 'Send message' }).click()
}

const isHistory = (url: URL) => /^\/api\/conversations\/[^/]+\/messages$/.test(url.pathname)

async function failHistoryLoads(page: Page, times: number) {
  let left = times
  await page.route(isHistory, async (route) => {
    if (route.request().method() === 'GET' && left > 0) {
      left -= 1
      await route.fulfill({ status: 503, body: 'unavailable' })
      return
    }
    await route.continue()
  })
}

test.describe('sending after a failed history load', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
    await send(page, 'Earlier question')
    await expect(page.getByTestId('message-balloon-assistant')).toHaveText('This is a stub reply.')
    await page.getByRole('button', { name: 'New chat', exact: true }).click()
  })

  test('a plain Send loads the conversation first, so the reply lands under its history', async ({
    page,
  }) => {
    await failHistoryLoads(page, 1)
    await page.getByRole('button', { name: 'Earlier question' }).click()
    await expect(page.getByText('Failed to load messages')).toBeVisible()

    await send(page, 'Next question')

    await expect(page.getByTestId('message-balloon-user')).toHaveText([
      'Earlier question',
      'Next question',
    ])
    await expect(page.getByTestId('message-balloon-assistant')).toHaveCount(2)
    await expect(page.locator('nav[aria-label="Conversations"] li')).toHaveCount(1)
  })

  test('the message waits as unsent when the conversation still does not load, and Retry sends it there', async ({
    page,
  }) => {
    await failHistoryLoads(page, 2)
    await page.getByRole('button', { name: 'Earlier question' }).click()
    await expect(page.getByText('Failed to load messages')).toBeVisible()

    await send(page, 'Next question')
    await page.getByRole('button', { name: 'Retry' }).click()

    await expect(page.getByTestId('message-balloon-user')).toHaveText([
      'Earlier question',
      'Next question',
    ])
    await expect(page.getByTestId('message-balloon-assistant')).toHaveCount(2)
    await expect(page.locator('nav[aria-label="Conversations"] li')).toHaveCount(1)
  })
})
