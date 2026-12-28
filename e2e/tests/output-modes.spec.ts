import { test, expect } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore, removeStoredOutputModes } from '../fixtures/firestore'

const TEXT_MODES = [
  { label: 'OpenUI Lang', brokenSource: 'root = Stack([Table("Average monthly rent"' },
  { label: 'A2UI', brokenSource: '"createSurface"' },
]

test.describe('output modes', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  const chip = (page: import('@playwright/test').Page) =>
    page.getByRole('button', { name: /^Output mode:/ })

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    test(`the mode popover stays inside a ${viewport.width}px window`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await chip(page).click()
      const popover = page.getByRole('dialog', { name: 'Output mode' })
      await expect(popover).toBeVisible()
      const box = await popover.boundingBox()
      expect(box).not.toBeNull()
      expect(box?.x).toBeGreaterThanOrEqual(0)
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(viewport.width)
    })
  }

  test('a new chat starts on Tools and its answer has no badge', async ({ page }) => {
    await expect(chip(page)).toHaveText(/Tools/)
    await page.getByPlaceholder('Message corgi').fill('/table')
    await page.getByRole('button', { name: 'Send message' }).click()
    await expect(page.getByTestId('table-card')).toBeVisible()
    await expect(page.getByTestId('mode-badge')).toHaveCount(0)
  })

  test('the chosen mode is kept per chat and badges its answers', async ({ page }) => {
    await chip(page).click()
    await page.getByRole('radio', { name: /OpenUI Lang/ }).click()
    await expect(chip(page)).toHaveText(/OpenUI Lang/)
    await page.getByPlaceholder('Message corgi').fill('/table')
    await page.getByRole('button', { name: 'Send message' }).click()
    const bubble = page.getByTestId('message-balloon-assistant')
    await expect(bubble.getByTestId('table-card')).toBeVisible()
    await expect(bubble.getByTestId('mode-badge')).toHaveText('OpenUI Lang')

    await page.getByRole('button', { name: 'New chat' }).click()
    await expect(chip(page)).toHaveText(/Tools/)

    await page.reload()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(chip(page)).toHaveText(/OpenUI Lang/)
    await expect(page.getByTestId('mode-badge')).toHaveText('OpenUI Lang')
  })

  async function send(page: import('@playwright/test').Page, message: string) {
    await page.getByPlaceholder('Message corgi').fill(message)
    await page.getByRole('button', { name: 'Send message' }).click()
  }

  async function reopenFirstChat(page: import('@playwright/test').Page) {
    await page.reload()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
  }

  test('a chat from before output modes reopens on Tools and keeps answering with tools', async ({
    page,
  }) => {
    await send(page, '/table')
    await expect(page.getByTestId('table-card')).toHaveCount(1)
    expect(await removeStoredOutputModes()).toBeGreaterThan(1)

    await reopenFirstChat(page)
    await expect(page.getByTestId('table-card')).toHaveCount(1)
    await expect(chip(page)).toHaveText(/Tools/)
    await expect(page.getByTestId('mode-badge')).toHaveCount(0)

    await send(page, '/table')
    await expect(page.getByTestId('table-card')).toHaveCount(2)
    await expect(page.getByTestId('mode-badge')).toHaveCount(0)
  })

  test('switching modes mid-chat changes only the next answer, and every answer keeps its mode after a reload', async ({
    page,
  }) => {
    await send(page, '/table')
    await expect(page.getByTestId('table-card')).toHaveCount(1)

    await chip(page).click()
    await page.getByRole('radio', { name: 'OpenUI Lang' }).click()
    await send(page, '/table')
    await expect(page.getByTestId('table-card')).toHaveCount(2)

    await chip(page).click()
    await page.getByRole('radio', { name: 'A2UI' }).click()
    await send(page, '/table')
    await expect(page.getByTestId('table-card')).toHaveCount(3)
    await expect(page.getByTestId('mode-badge')).toHaveText(['OpenUI Lang', 'A2UI'])

    await reopenFirstChat(page)
    await expect(page.getByTestId('table-card')).toHaveCount(3)
    await expect(page.getByTestId('message-balloon-assistant')).toHaveCount(3)
    await expect(page.getByTestId('mode-badge')).toHaveText(['OpenUI Lang', 'A2UI'])
    await expect(
      page.getByTestId('message-balloon-assistant').first().getByTestId('mode-badge')
    ).toHaveCount(0)
    await expect(chip(page)).toHaveText(/A2UI/)
  })

  for (const { label, brokenSource } of TEXT_MODES) {
    test.describe(`${label} mode`, () => {
      async function sendInOpenUI(page: import('@playwright/test').Page, message: string) {
        await chip(page).click()
        await page.getByRole('radio', { name: label }).click()
        await page.getByPlaceholder('Message corgi').fill(message)
        await page.getByRole('button', { name: 'Send message' }).click()
      }

      test('renders the same table as tools mode between the texts, with the badge, and keeps it after a reload', async ({
        page,
      }) => {
        await sendInOpenUI(page, '/table')
        const table = page.getByRole('table', { name: /^Average monthly rent, one-bedroom\./ })
        await expect(table).toBeVisible()
        await expect(table.getByRole('row')).toHaveCount(7)
        await expect(table.getByRole('cell', { name: '152,000' })).toHaveCSS('text-align', 'right')
        await expect(table.getByRole('cell', { name: '4.5%' })).toBeVisible()

        const bubble = page.getByTestId('message-balloon-assistant')
        await expect(bubble).toHaveCount(1)
        const texts = bubble.getByTestId('assistant-text')
        await expect(texts).toHaveText(['Here are the rents.', 'Tokyo is the most expensive.'])
        const cardBox = await bubble.getByTestId('table-card').boundingBox()
        expect((await texts.first().boundingBox())!.y).toBeLessThan(cardBox!.y)
        expect(cardBox!.y).toBeLessThan((await texts.last().boundingBox())!.y)
        await expect(bubble.getByTestId('mode-badge')).toHaveText(label)
        await expect(bubble).not.toContainText('openui-lang')
        await expect(bubble).not.toContainText('createSurface')

        await page.reload()
        await page.locator('[data-testid^="conversation-row-"]').first().click()
        await expect(page.getByTestId('table-card').getByRole('row')).toHaveCount(7)
        await expect(page.getByTestId('mode-badge')).toHaveText(label)
      })

      test('a broken block shows the notice and its source as code, with no table card', async ({
        page,
      }) => {
        await sendInOpenUI(page, '/table-broken')
        const bubble = page.getByTestId('message-balloon-assistant')
        await expect(bubble.getByTestId('notice')).toHaveText(
          `Couldn't show this as UI (the ${label} block was invalid), so here it is as text.`
        )
        await expect(bubble.locator('pre code')).toContainText(brokenSource)
        await expect(page.getByTestId('table-card')).toHaveCount(0)
        await expect(bubble.getByText('Tokyo is the most expensive.')).toBeVisible()
      })

      test('an unclosed block shows the cut-off notice and keeps the reply', async ({ page }) => {
        await sendInOpenUI(page, '/table-unclosed')
        const bubble = page.getByTestId('message-balloon-assistant')
        await expect(bubble.getByTestId('notice')).toHaveText(
          `Couldn't show this as UI (the ${label} block was cut off), so here it is as text.`
        )
        await expect(bubble.getByText('Here are the rents.')).toBeVisible()
        await expect(page.getByTestId('table-card')).toHaveCount(0)
      })

      test('HTML in a cell renders as text', async ({ page }) => {
        await sendInOpenUI(page, '/table-html')
        const table = page.getByTestId('table-card')
        await expect(
          table.getByRole('cell', { name: '<img src=x onerror=alert(1)>' })
        ).toBeVisible()
        await expect(page.locator('img[src="x"]')).toHaveCount(0)
      })
    })
  }
})
