import { test, expect, type Page } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

async function startChat(page: Page) {
  await page.getByPlaceholder('Message corgi').fill('Rents in Tokyo')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.getByTestId('message-balloon-assistant')).toHaveText('This is a stub reply.')
}

const visibleTopHeadings = (page: Page) =>
  page.getByRole('heading', { level: 1 }).filter({ visible: true })

test.describe('header on a 390px phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('names the app in the header of a new chat', async ({ page }) => {
    const banner = page.getByRole('banner')
    await expect(banner.getByText('corgi', { exact: true })).toBeVisible()
    await expect(visibleTopHeadings(page)).toHaveText(['Start a conversation'])
  })

  test('keeps the app name in the header and heads the chat with its title', async ({ page }) => {
    await startChat(page)

    const banner = page.getByRole('banner')
    await expect(banner.getByText('corgi', { exact: true })).toBeVisible()
    await expect(banner.getByRole('heading')).toHaveCount(0)
    await expect(visibleTopHeadings(page)).toHaveText(['Rents in Tokyo'])
    await expect(page.getByTestId('message-list')).toContainText('Rents in Tokyo')
  })
})

test.describe('header at 1280px', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('keeps the chat title in the header and the app name in the sidebar', async ({ page }) => {
    await startChat(page)

    const banner = page.getByRole('banner')
    await expect(banner.getByRole('heading', { level: 1 })).toHaveText('Rents in Tokyo')
    await expect(banner.getByText('corgi', { exact: true })).toBeHidden()
    await expect(visibleTopHeadings(page)).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'corgi' })).toBeVisible()
  })
})
