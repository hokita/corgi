import { test, expect } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

const isList = (method: string, url: string) =>
  method === 'GET' && url.endsWith('/api/conversations')

test('the first message sent while the list loads leaves one titled row', async ({ page }) => {
  await clearFirestore()
  let releaseLists: () => void = () => {}
  const listsHeld = new Promise<void>((resolve) => {
    releaseLists = resolve
  })
  await page.route('**/api/conversations', async (route) => {
    if (isList(route.request().method(), route.request().url())) {
      await listsHeld
      await route.continue()
      return
    }
    const response = await route.fetch()
    const listed = page.waitForResponse((r) => isList(r.request().method(), r.url()))
    releaseLists()
    await listed
    await route.fulfill({ response })
  })

  await signIn(page)
  await page.getByPlaceholder('Message corgi').fill('Rents in Tokyo since 2022')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByTestId('message-balloon-assistant')).toHaveText('This is a stub reply.')

  const rows = page.locator('nav[aria-label="Conversations"] [data-testid^="conversation-row-"]')
  await expect(rows).toHaveCount(1)
  await expect(rows).toHaveText('Rents in Tokyo since 2022')
})
