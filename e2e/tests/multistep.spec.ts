import { test, expect } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

test.describe('multi-step loop', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('keeps the answer written after a tool call that followed text', async ({ page }) => {
    await page.getByPlaceholder('Message corgi').fill('/multi')
    await page.getByRole('button', { name: 'Send message' }).click()

    const balloon = page.getByTestId('message-balloon-assistant')
    await expect(balloon.getByTestId('assistant-text')).toHaveText([
      'Let me check your saved mistakes.',
      'Here is the follow-up answer.',
    ])
    await expect(balloon).toHaveCount(1)
    await expect(balloon.getByTestId('activity-row')).toHaveText('Fetched your mistakes')
  })

  test('stops after the step limit with a notice', async ({ page }) => {
    await page.getByPlaceholder('Message corgi').fill('/loop')
    await page.getByRole('button', { name: 'Send message' }).click()

    await expect(page.getByTestId('notice')).toHaveText('⚠️ Stopped after 5 tool steps.')
    await expect(page.getByRole('button', { name: 'Used 5 tools' })).toBeVisible()
  })

  test('stops at the turn deadline with a notice and keeps the text', async ({ page }) => {
    await page.getByPlaceholder('Message corgi').fill('/stall')
    await page.getByRole('button', { name: 'Send message' }).click()

    await expect(page.getByTestId('message-balloon-assistant')).toHaveText('Working on it')
    await expect(page.getByTestId('notice')).toHaveText('⚠️ Stopped after 4 s.', {
      timeout: 10_000,
    })
    await expect(page.getByPlaceholder('Message corgi')).toBeEnabled()
  })
})
