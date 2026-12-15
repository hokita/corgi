import { test, expect, type Page } from '@playwright/test'
import { clearFirestore } from '../fixtures/firestore'
import { deploy, openControlled, outlastStartupWindow } from '../sw/site'

const PROMPT_MARKER = 'corgi-sw-prompt-v1'

function controllerChangesAfterUpdate(page: Page): Promise<'took over' | 'waiting'> {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration()
    const tookOver = new Promise<'took over'>((resolve) =>
      navigator.serviceWorker.addEventListener('controllerchange', () => resolve('took over'))
    )
    await registration!.update()
    const settled = new Promise<'waiting'>((resolve) => {
      const poll = () => (registration!.waiting ? resolve('waiting') : setTimeout(poll, 50))
      poll()
    })
    return Promise.race([tookOver, settled])
  })
}

test.beforeEach(async () => {
  deploy('a')
  await clearFirestore()
})

test.describe('legacy service worker takeover', () => {
  test('a prompt-mode SW marks itself, so the next one waits', async ({ page }) => {
    await openControlled(page)
    expect(await page.evaluate((name) => caches.has(name), PROMPT_MARKER)).toBe(true)
    await outlastStartupWindow(page)
    await page.getByPlaceholder('Message...').fill('busy')

    deploy('b')

    expect(await controllerChangesAfterUpdate(page)).toBe('waiting')
  })

  test('a new SW takes over at once when the active one predates the marker', async ({ page }) => {
    await openControlled(page)
    await outlastStartupWindow(page)
    await page.getByPlaceholder('Message...').fill('busy')
    await page.evaluate((name) => caches.delete(name), PROMPT_MARKER)

    deploy('b')

    expect(await controllerChangesAfterUpdate(page)).toBe('took over')
    await expect(page.getByText('A new version of corgi is ready')).toBeVisible()
    await expect.poll(() => page.evaluate((name) => caches.has(name), PROMPT_MARKER)).toBe(true)
  })
})
