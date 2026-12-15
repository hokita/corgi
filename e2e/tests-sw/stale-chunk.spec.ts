import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { clearFirestore } from '../fixtures/firestore'
import {
  becomeVisible,
  countNavigations,
  deploy,
  installUpdate,
  openControlled,
  outlastStartupWindow,
  runningBuild,
  waitForControlledPage,
} from '../sw/site'

const tableName = /^Average monthly rent, one-bedroom\./

test.beforeEach(async () => {
  deploy('a')
  await clearFirestore()
})

async function oldTabAfterAnotherTabUpdated(context: BrowserContext, page: Page) {
  await openControlled(page)
  const other = await context.newPage()
  await other.goto('/')
  await waitForControlledPage(other)
  await other.getByPlaceholder('Message...').fill('/table')
  await other.getByRole('button', { name: 'Send message' }).click()
  await expect(other.getByRole('table', { name: tableName })).toBeVisible()
  await page.reload()
  await expect(page.getByText('Start a conversation')).toBeVisible()
  await outlastStartupWindow(page)
  await page.getByPlaceholder('Message...').fill('busy while the deploy lands')

  deploy('b')
  await installUpdate(other)
  await becomeVisible(other)
  await expect.poll(() => runningBuild(other), { timeout: 15_000 }).toBe('sw-b')
  await expect(page.getByText('A new version of corgi is ready')).toBeVisible()
  expect(await runningBuild(page)).toBe('sw-a')

  await page.getByPlaceholder('Message...').fill('')
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.clearBrowserCache')
}

async function openTheTableConversation(page: Page) {
  await page.getByRole('button', { name: 'Toggle menu' }).click()
  await page.locator('[data-testid^="conversation-row-"]').first().click()
}

test('a stale table chunk shows the reload card, not a blank page', async ({ context, page }) => {
  await oldTabAfterAnotherTabUpdated(context, page)
  await page.evaluate(() => sessionStorage.setItem('corgi:preload-reload-at', String(Date.now())))
  const navigations = countNavigations(page)

  await openTheTableConversation(page)

  const card = page.getByTestId('stale-chunk-card')
  await expect(card).toContainText('This table needs the latest version')
  await expect(page.getByTestId('message-balloon-assistant')).toContainText('Here are the rents.')
  await expect(page.getByText('/table', { exact: true })).toBeVisible()
  expect(navigations()).toBe(0)

  await card.getByRole('button', { name: 'Reload to show it' }).click()
  await expect(page.getByRole('table', { name: tableName })).toBeVisible({ timeout: 15_000 })
  expect(await runningBuild(page)).toBe('sw-b')
})

test('an idle tab reloads once on a stale chunk and reopens the conversation', async ({
  context,
  page,
}) => {
  await oldTabAfterAnotherTabUpdated(context, page)

  await openTheTableConversation(page)

  await expect(page.getByRole('table', { name: tableName })).toBeVisible({ timeout: 15_000 })
  expect(await runningBuild(page)).toBe('sw-b')
  await expect(page.getByTestId('stale-chunk-card')).toHaveCount(0)
})
