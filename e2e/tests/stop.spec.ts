import { test, expect, type Request } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { assistantMessages, clearFirestore } from '../fixtures/firestore'

test.describe('stop', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('stops a streaming reply and keeps the partial answer after a reload', async ({ page }) => {
    await page.getByPlaceholder('Message corgi').fill('/slow please')
    await page.getByRole('button', { name: 'Send message' }).click()

    const answer = page.getByTestId('message-balloon-assistant')
    await expect(answer).toContainText('Slow reply started.')
    const isStream = (request: Request) =>
      request.method() === 'POST' && new URL(request.url()).pathname === '/api/conversations'
    const streamEnded = Promise.race([
      page.waitForEvent('requestfailed', isStream),
      page.waitForEvent('requestfinished', isStream),
    ])
    await page.getByRole('button', { name: 'Stop response' }).click()
    await streamEnded

    await expect
      .poll(async () => (await assistantMessages()).map((m) => m.status), { timeout: 3_000 })
      .toEqual(['interrupted'])
    const [stored] = await assistantMessages()
    expect(stored.content).toContain('Slow reply started.')
    expect(stored.content).not.toContain('More. More. More. More. More. More. More. More.')

    await expect(page.getByRole('button', { name: 'Send message' })).toBeVisible()
    await expect(page.getByPlaceholder('Message corgi')).toBeEnabled()
    await expect(answer).toHaveText(stored.content)

    await page.reload()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(page.getByTestId('message-balloon-assistant')).toContainText('Slow reply started.')
    await expect(page.getByTestId('message-balloon-assistant')).not.toContainText(
      'More. More. More. More. More. More. More. More. More. More.'
    )
  })
})
