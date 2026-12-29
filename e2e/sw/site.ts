import { renameSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import { expect, type Page } from '@playwright/test'
import { SITE_DIR } from './ports'
import { signIn } from '../fixtures/auth'

export function deploy(build: 'a' | 'b') {
  const next = path.join(SITE_DIR, 'current.next')
  symlinkSync(build, next)
  renameSync(next, path.join(SITE_DIR, 'current'))
}

export async function runningBuild(page: Page): Promise<string> {
  const build = page.locator('nav[aria-label="Conversations"]').getByText(/^Build /)
  return (await build.innerText()).replace('Build ', '')
}

export async function waitForControlledPage(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true)
}

export async function openControlled(page: Page) {
  await page.clock.install()
  await signIn(page)
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await expect(page.getByText('Start a conversation')).toBeVisible()
  await waitForControlledPage(page)
}

export async function becomeVisible(page: Page) {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
}

export async function outlastStartupWindow(page: Page) {
  await page.clock.fastForward(5_500)
}

export function countNavigations(page: Page): () => number {
  let count = 0
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) count += 1
  })
  return () => count
}

export async function installUpdate(page: Page) {
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration) throw new Error('no service worker registration')
    const installed = new Promise<void>((resolve) => {
      const awaitInstalled = (worker: ServiceWorker | null) =>
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed') resolve()
        })
      awaitInstalled(registration.installing)
      registration.addEventListener('updatefound', () => awaitInstalled(registration.installing))
    })
    if (!registration.waiting) await registration.update()
    if (!registration.waiting) await installed
  })
}

export async function activateWaitingWorker(page: Page) {
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration()
    const switched = new Promise((resolve) =>
      navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true })
    )
    registration!.waiting!.postMessage({ type: 'SKIP_WAITING' })
    await switched
  })
}
