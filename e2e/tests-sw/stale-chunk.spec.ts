import { test, expect } from '@playwright/test'
import { clearFirestore } from '../fixtures/firestore'
import {
  becomeVisible,
  deploy,
  openControlled,
  outlastStartupWindow,
  runningBuild,
  waitForControlledPage,
} from '../sw/site'

test.beforeEach(async () => {
  deploy('a')
  await clearFirestore()
})

test('a stale table chunk shows the reload card, not a blank page', async ({ context, page }) => {
  await openControlled(page)
  const other = await context.newPage()
  await other.goto('/')
  await waitForControlledPage(other)
  await outlastStartupWindow(page)
  await page.getByPlaceholder('Message...').fill('/table')

  deploy('b')
  await becomeVisible(other)
  await expect.poll(() => runningBuild(other), { timeout: 15_000 }).toBe('sw-b')
  await expect(page.getByText('A new version of corgi is ready')).toBeVisible()

  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.clearBrowserCache')

  await page.getByRole('button', { name: 'Send message' }).click()

  const card = page.getByTestId('stale-chunk-card')
  await expect(card).toContainText('This table needs the latest version')
  await expect(page.getByTestId('message-balloon-assistant')).toContainText('Here are the rents.')
  await expect(page.getByText('/table')).toBeVisible()
  expect(await page.locator('#root').evaluate((root) => root.childElementCount)).toBeGreaterThan(0)

  await page.getByRole('button', { name: 'Send message' }).waitFor()
  await card.getByRole('button', { name: 'Reload to show it' }).click()
  await expect.poll(() => runningBuild(page), { timeout: 15_000 }).toBe('sw-b')
})
