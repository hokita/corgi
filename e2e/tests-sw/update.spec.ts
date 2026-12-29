import { test, expect } from '@playwright/test'
import { clearFirestore } from '../fixtures/firestore'
import {
  activateWaitingWorker,
  becomeVisible,
  countNavigations,
  deploy,
  installUpdate,
  openControlled,
  outlastStartupWindow,
  runningBuild,
  waitForControlledPage,
} from '../sw/site'

const bar = 'A new version of corgi is ready'

test.describe('service worker updates', () => {
  test.beforeEach(async () => {
    deploy('a')
    await clearFirestore()
  })

  test('the first load after a deploy runs the new build', async ({ page }) => {
    await openControlled(page)
    expect(await runningBuild(page)).toBe('sw-a')

    deploy('b')
    await page.reload()
    await expect(page.getByText('Start a conversation')).toBeVisible()

    expect(await runningBuild(page)).toBe('sw-b')
  })

  test('a long-lived tab shows the bar during a streaming reply and does not reload', async ({
    page,
  }) => {
    await openControlled(page)
    await outlastStartupWindow(page)
    const navigations = countNavigations(page)

    await page.getByPlaceholder('Message corgi').fill('/slow please')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByRole('button', { name: 'Stop response' })).toBeVisible()

    deploy('b')
    await becomeVisible(page)

    await expect(page.getByText(bar)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Stop response' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Send message' })).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByTestId('message-balloon-assistant')).toContainText('Slow reply started.')
    await expect(page.getByText(bar)).toBeVisible()
    expect(navigations()).toBe(0)
  })

  test('an idle tab that comes back to the foreground reloads silently into the new build', async ({
    page,
  }) => {
    await openControlled(page)
    await outlastStartupWindow(page)

    deploy('b')
    await installUpdate(page)
    await becomeVisible(page)

    await expect.poll(() => runningBuild(page), { timeout: 15_000 }).toBe('sw-b')
    await expect(page.getByText(bar)).toHaveCount(0)
  })

  test('the draft survives Reload', async ({ page }) => {
    await openControlled(page)
    await outlastStartupWindow(page)
    await page.getByPlaceholder('Message corgi').fill('a draft I have not sent')

    deploy('b')
    await becomeVisible(page)
    await page.getByRole('button', { name: 'Reload' }).click()

    await expect.poll(() => runningBuild(page), { timeout: 15_000 }).toBe('sw-b')
    await expect(page.getByPlaceholder('Message corgi')).toHaveValue('a draft I have not sent')
  })

  test('two tabs: the idle tab follows silently, the busy tab shows the bar', async ({
    context,
    page,
  }) => {
    await openControlled(page)
    const other = await context.newPage()
    await other.goto('/')
    await expect(other.getByText('Start a conversation')).toBeVisible()
    await waitForControlledPage(other)
    await outlastStartupWindow(page)
    await page.getByPlaceholder('Message corgi').fill('busy with a draft')
    const busyNavigations = countNavigations(page)

    deploy('b')
    await installUpdate(other)
    await becomeVisible(other)
    await expect.poll(() => runningBuild(other), { timeout: 15_000 }).toBe('sw-b')
    await expect(page.getByText(bar)).toBeVisible()
    expect(busyNavigations()).toBe(0)
    await expect(page.getByPlaceholder('Message corgi')).toHaveValue('busy with a draft')
  })

  test('offline, the app shell still loads from the cache', async ({ context, page }) => {
    await openControlled(page)
    await context.setOffline(true)
    const started = Date.now()
    await page.reload()
    await expect(page.getByRole('button', { name: 'corgi' })).toBeVisible()
    expect(Date.now() - started).toBeLessThan(5_000)
    await context.setOffline(false)
  })

  test('offline after an update, the app opens the new build, not an older cached page', async ({
    context,
    page,
  }) => {
    await openControlled(page)
    await outlastStartupWindow(page)
    await page.getByPlaceholder('Message corgi').fill('busy, so this tab stays on A')

    deploy('b')
    await installUpdate(page)
    await activateWaitingWorker(page)
    expect(await runningBuild(page)).toBe('sw-a')

    await context.setOffline(true)
    const offline = await context.newPage()
    await offline.goto('/')
    await expect(offline.getByRole('button', { name: 'corgi' })).toBeVisible()
    expect(await runningBuild(offline)).toBe('sw-b')
    await context.setOffline(false)
  })

  test('a stalled navigation falls back to the precached shell within 3.5 s', async ({
    context,
    page,
  }) => {
    await openControlled(page)
    await outlastStartupWindow(page)
    await page.getByPlaceholder('Message corgi').fill('busy, so this tab stays on A')
    deploy('b')
    await installUpdate(page)
    await activateWaitingWorker(page)

    let stalledAt: number | undefined
    let releaseNavigation: () => void = () => undefined
    const navigationReleased = new Promise<void>((resolve) => {
      releaseNavigation = resolve
    })
    await context.route(
      (url) => url.pathname === '/',
      async (route) => {
        stalledAt ??= Date.now()
        await navigationReleased
        await route.continue().catch(() => {})
      }
    )
    const fresh = await context.newPage()
    const started = Date.now()
    await fresh.goto('/', { waitUntil: 'commit' })
    const committed = Date.now()
    await expect(fresh.getByRole('button', { name: 'corgi' })).toBeVisible()
    expect(stalledAt).toBeDefined()
    const shellMs = committed - stalledAt!
    test.info().annotations.push({
      type: 'stalled-navigation-ms',
      description: `shell after the stalled request ${shellMs}, page load ${committed - started}`,
    })

    expect(shellMs).toBeGreaterThan(2_500)
    expect(shellMs).toBeLessThan(3_500)
    expect(await runningBuild(fresh)).toBe('sw-b')
    releaseNavigation()
    await context.unrouteAll({ behavior: 'ignoreErrors' })
  })
})
