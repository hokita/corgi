import { test, expect, type Page } from '@playwright/test'
import { clearFirestore } from '../fixtures/firestore'
import { deploy, openControlled, runningBuild } from '../sw/site'

const BUDGET_MS = 100

test.use({ viewport: { width: 375, height: 667 } })

async function throttleCpu(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
}

function msUntilThinkingInView(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const composer = document.querySelector('textarea')!.parentElement!
        const send = document.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!
        const started = performance.now()
        const giveUp = window.setTimeout(() => reject(new Error('never in view')), 5_000)
        function check() {
          const thinking = Array.from(document.querySelectorAll('[role="status"]')).find((el) =>
            el.textContent?.includes('Thinking…')
          )
          if (thinking) {
            const box = thinking.getBoundingClientRect()
            if (box.top >= 0 && box.bottom <= composer.getBoundingClientRect().top) {
              window.clearTimeout(giveUp)
              resolve(performance.now() - started)
              return
            }
          }
          requestAnimationFrame(check)
        }
        send.click()
        requestAnimationFrame(check)
      })
  )
}

test.beforeEach(async () => {
  deploy('a')
  await clearFirestore()
})

test('the Thinking bubble is in view within 100 ms on the first load after a deploy', async ({
  page,
}) => {
  await openControlled(page)
  deploy('b')
  await page.reload()
  expect(await runningBuild(page)).toBe('sw-b')
  await throttleCpu(page)

  await page.getByPlaceholder('Message corgi').fill('/ponder Explain what cpu is')
  const ms = await msUntilThinkingInView(page)
  test.info().annotations.push({ type: 'thinking-in-view-ms', description: ms.toFixed(1) })
  expect(ms).toBeLessThan(BUDGET_MS)
})

test('the Thinking bubble is in view within 100 ms for a follow-up in a long conversation', async ({
  page,
}) => {
  await openControlled(page)
  for (let i = 0; i < 12; i++) {
    await page.getByPlaceholder('Message corgi').fill(`Tell me fact number ${i} about corgis`)
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByRole('button', { name: 'Send message' })).toBeVisible()
    await expect(page.getByPlaceholder('Message corgi')).toBeEnabled()
  }
  const list = page.getByTestId('message-list')
  expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(667)
  await throttleCpu(page)

  await page.getByPlaceholder('Message corgi').fill('/ponder Explain what cpu is')
  const ms = await msUntilThinkingInView(page)
  test.info().annotations.push({ type: 'thinking-in-view-ms', description: ms.toFixed(1) })
  expect(ms).toBeLessThan(BUDGET_MS)
})
