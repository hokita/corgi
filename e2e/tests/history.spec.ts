import { test, expect } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

test.describe('history', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('switches between, deletes, and starts new conversations', async ({ page }) => {
    await page.getByPlaceholder('Message corgi').fill('Conversation A')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByTestId('message-balloon-assistant')).toHaveText('This is a stub reply.')

    await page.getByRole('button', { name: 'New chat', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Start a conversation' })).toBeVisible()

    await page.getByPlaceholder('Message corgi').fill('Conversation B')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByTestId('message-balloon-assistant')).toHaveText('This is a stub reply.')

    const rows = page.locator('[data-testid^="conversation-row-"]')
    await expect(rows).toHaveCount(2)
    const conversationARow = rows.filter({ hasText: 'Conversation A' })
    const conversationBRow = rows.filter({ hasText: 'Conversation B' })
    await expect(conversationARow).toBeVisible()
    await expect(conversationBRow).toBeVisible()

    await conversationARow.click()
    await expect(page.getByTestId('message-balloon-user')).toHaveText('Conversation A')

    await conversationBRow.getByRole('button', { name: 'Delete conversation' }).click()
    const confirmDialog = page.getByRole('alertdialog', { name: 'Delete this chat?' })
    await expect(confirmDialog).toContainText('This cannot be undone.')
    await confirmDialog.getByRole('button', { name: 'Delete' }).click()
    await expect(confirmDialog).toHaveCount(0)
    await expect(conversationBRow).toHaveCount(0)
    await expect(rows).toHaveCount(1)

    await page
      .getByRole('navigation', { name: 'Conversations' })
      .getByRole('button', { name: 'New chat' })
      .click()
    await expect(page.getByRole('heading', { name: 'Start a conversation' })).toBeVisible()
  })

  test('keeps a conversation when its deletion is cancelled or dismissed', async ({ page }) => {
    await page.getByPlaceholder('Message corgi').fill('Keep me')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByTestId('message-balloon-assistant')).toHaveText('This is a stub reply.')

    const row = page.locator('[data-testid^="conversation-row-"]').filter({ hasText: 'Keep me' })
    const deleteButton = row.getByRole('button', { name: 'Delete conversation' })
    const confirmDialog = page.getByRole('alertdialog', { name: 'Delete this chat?' })

    await deleteButton.click()
    await expect(confirmDialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
    await confirmDialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(confirmDialog).toHaveCount(0)

    await deleteButton.click()
    await page.keyboard.press('Escape')
    await expect(confirmDialog).toHaveCount(0)

    await deleteButton.click()
    await page.mouse.click(5, 5)
    await expect(confirmDialog).toHaveCount(0)

    await expect(row).toBeVisible()
    await page.reload()
    await expect(row).toBeVisible()
  })

  test('says when the list fails to load and retries it', async ({ page }) => {
    await page.getByPlaceholder('Message corgi').fill('Saved chat')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByTestId('message-balloon-assistant')).toHaveText('This is a stub reply.')

    let listFails = true
    await page.route(
      (url) => url.pathname === '/api/conversations',
      (route) =>
        listFails && route.request().method() === 'GET'
          ? route.fulfill({ status: 500, body: '{}' })
          : route.fallback()
    )
    await page.reload()
    await expect(page.getByRole('alert')).toContainText("Couldn't load your conversations.")
    await expect(page.getByText('No conversations yet')).toHaveCount(0)

    listFails = false
    await page.getByRole('button', { name: 'Retry' }).click()
    await expect(
      page.locator('[data-testid^="conversation-row-"]').filter({ hasText: 'Saved chat' })
    ).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 } })

    test('opens the drawer, selects a conversation, and the drawer closes', async ({ page }) => {
      await page.getByPlaceholder('Message corgi').fill('Phone chat')
      await page.getByRole('button', { name: 'Send message' }).click()
      await expect(page.getByTestId('message-balloon-assistant')).toHaveText(
        'This is a stub reply.'
      )
      await page.getByRole('button', { name: 'New chat' }).click()
      await expect(page.getByRole('heading', { name: 'Start a conversation' })).toBeVisible()
      await expect(page.getByRole('navigation', { name: 'Conversations' })).toBeHidden()

      await page.getByRole('button', { name: 'Open conversations' }).click()
      const drawer = page.getByRole('dialog', { name: 'Conversations' })
      await drawer.getByRole('button', { name: 'Phone chat' }).click()

      await expect(drawer).toHaveCount(0)
      await expect(page.getByTestId('message-balloon-user')).toHaveText('Phone chat')
      await expect(page.getByRole('heading', { name: 'Phone chat' })).toBeVisible()
    })

    test('drawer closes when the window widens', async ({ page }) => {
      await page.getByRole('button', { name: 'Open conversations' }).click()
      const drawer = page.getByRole('dialog', { name: 'Conversations' })
      await expect(drawer).toBeVisible()

      await page.setViewportSize({ width: 1280, height: 800 })
      await expect(drawer).toBeHidden()
      await expect(page.getByRole('navigation', { name: 'Conversations' })).toBeVisible()
    })
  })
})
