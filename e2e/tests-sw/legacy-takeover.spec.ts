import { test, expect, type Page } from '@playwright/test'
import { clearFirestore } from '../fixtures/firestore'
import { deploy, openControlled, outlastStartupWindow } from '../sw/site'

const PROMPT_MARKER = 'corgi-sw-prompt-v1'
const NEVER_TOOK_OVER_MS = 20_000
const NO_SELF_TAKEOVER_WINDOW_MS = 1_000

function updateAndAwaitTakeover(page: Page): Promise<string> {
  return page.evaluate(async (failAfterMs) => {
    const registration = (await navigator.serviceWorker.getRegistration())!
    const tookOver = new Promise<'controllerchange'>((resolve) =>
      navigator.serviceWorker.addEventListener(
        'controllerchange',
        () => resolve('controllerchange'),
        {
          once: true,
        }
      )
    )
    const gaveUp = new Promise<'no takeover'>((resolve) =>
      setTimeout(() => resolve('no takeover'), failAfterMs)
    )
    await registration.update()
    if ((await Promise.race([tookOver, gaveUp])) === 'no takeover') return 'no takeover'
    const worker = registration.active!
    if (worker.state !== 'activated') {
      await new Promise((resolve) =>
        worker.addEventListener('statechange', () => worker.state === 'activated' && resolve(null))
      )
    }
    return `took over, ${worker.state}`
  }, NEVER_TOOK_OVER_MS)
}

function updateAndObserveWaiting(page: Page) {
  return page.evaluate(async (noSelfTakeoverWindowMs) => {
    const registration = (await navigator.serviceWorker.getRegistration())!
    let controllerChanged = false
    navigator.serviceWorker.addEventListener('controllerchange', () => (controllerChanged = true))
    const found = new Promise<ServiceWorker>((resolve) =>
      registration.addEventListener('updatefound', () => resolve(registration.installing!), {
        once: true,
      })
    )
    await registration.update()
    const worker = await found
    if (worker.state === 'installing') {
      await new Promise((resolve) =>
        worker.addEventListener('statechange', resolve, { once: true })
      )
    }
    const afterInstall = worker.state
    await new Promise((resolve) => setTimeout(resolve, noSelfTakeoverWindowMs))
    const afterWindow = { afterInstall, state: worker.state, controllerChanged }
    if (worker.state !== 'installed' || controllerChanged) {
      return { ...afterWindow, takesOverOnSkipWaiting: false }
    }
    const released = new Promise((resolve) =>
      navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true })
    )
    worker.postMessage({ type: 'SKIP_WAITING' })
    await released
    return { ...afterWindow, takesOverOnSkipWaiting: true }
  }, NO_SELF_TAKEOVER_WINDOW_MS)
}

test.beforeEach(async () => {
  deploy('a')
  await clearFirestore()
})

test.describe('legacy service worker takeover', () => {
  test('a prompt-mode SW marks itself, so the next one waits for SKIP_WAITING', async ({
    page,
  }) => {
    await openControlled(page)
    expect(await page.evaluate((name) => caches.has(name), PROMPT_MARKER)).toBe(true)
    await outlastStartupWindow(page)
    await page.getByPlaceholder('Message corgi').fill('busy')

    deploy('b')

    expect(await updateAndObserveWaiting(page)).toEqual({
      afterInstall: 'installed',
      state: 'installed',
      controllerChanged: false,
      takesOverOnSkipWaiting: true,
    })
  })

  test('a new SW takes over at once when the active one predates the marker', async ({ page }) => {
    await openControlled(page)
    await outlastStartupWindow(page)
    await page.getByPlaceholder('Message corgi').fill('busy')
    await page.evaluate((name) => caches.delete(name), PROMPT_MARKER)

    deploy('b')

    expect(await updateAndAwaitTakeover(page)).toBe('took over, activated')
    await expect(page.getByText('A new version of corgi is ready')).toBeVisible()
    await expect.poll(() => page.evaluate((name) => caches.has(name), PROMPT_MARKER)).toBe(true)
  })
})
