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
  const avatar = page.getByRole('img', { name: 'user' })
  await avatar.click()
  const text = await page.getByText(/^Build /).textContent()
  await avatar.click()
  return text!.replace('Build ', '')
}

export async function waitForControlledPage(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true)
}

export async function openControlled(page: Page) {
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
  await page.waitForTimeout(5_500)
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
    await registration!.update()
    while (!registration!.waiting) await new Promise((resolve) => setTimeout(resolve, 50))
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
