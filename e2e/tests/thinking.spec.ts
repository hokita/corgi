import { test, expect, type Locator, type Page } from '@playwright/test'
import { signIn } from '../fixtures/auth'
import { clearFirestore } from '../fixtures/firestore'

test.describe('thinking indicator', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  test('shows Thinking… while the reply is empty, across a silent tool step, until the text arrives', async ({
    page,
  }) => {
    await page.getByPlaceholder('Message...').fill('/ponder Explain what cpu is')
    await page.getByRole('button', { name: 'Send message' }).click()

    const thinking = page.getByRole('status').filter({ hasText: 'Thinking…' })
    await expect(thinking).toBeVisible()
    await expect(page.getByRole('button', { name: 'Stop response' })).toBeVisible()
    await page.waitForTimeout(2000)
    await expect(thinking).toBeVisible()
    await expect(page.getByTestId('message-balloon-assistant')).toHaveCount(0)

    await expect(page.getByTestId('message-balloon-assistant')).toHaveText(
      'Here is my answer after pondering.'
    )
    await expect(thinking).toHaveCount(0)
  })

  test('disappears when the user stops before any content', async ({ page }) => {
    await page.getByPlaceholder('Message...').fill('/ponder Explain what cpu is')
    await page.getByRole('button', { name: 'Send message' }).click()

    const thinking = page.getByRole('status').filter({ hasText: 'Thinking…' })
    await expect(thinking).toBeVisible()
    await page.getByRole('button', { name: 'Stop response' }).click()

    await expect(page.getByRole('button', { name: 'Send message' })).toBeVisible()
    await expect(thinking).toHaveCount(0)
  })

  test('does not spin when the user prefers reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.getByPlaceholder('Message...').fill('/ponder Explain what cpu is')
    await page.getByRole('button', { name: 'Send message' }).click()

    const spinner = page.getByRole('status').filter({ hasText: 'Thinking…' }).locator('svg')
    await expect(spinner).toBeVisible()
    await expect
      .poll(() => spinner.evaluate((el) => getComputedStyle(el).animationIterationCount))
      .toBe('1')
  })

  test('shows only the bubble before any reasoning', async ({ page }) => {
    await page.getByPlaceholder('Message...').fill('/ponder Explain what cpu is')
    await page.getByRole('button', { name: 'Send message' }).click()

    await expect(page.getByTestId('thinking-indicator')).toBeVisible()
    await expect(page.getByTestId('thinking-reasoning')).toHaveCount(0)
    await expect(page.getByTestId('reasoning-row')).toHaveCount(0)
  })
})

test.describe('reasoning inside the thinking bubble', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  async function muse(page: Page) {
    await page.getByPlaceholder('Message...').fill('/muse What changed in rents?')
    await page.getByRole('button', { name: 'Send message' }).click()
  }

  test('streams the reasoning inside the bubble, then hands it to the Thought row', async ({
    page,
  }) => {
    await muse(page)
    const bubble = page.getByTestId('thinking-indicator')
    const rows = page.getByTestId('reasoning-row')

    await expect(bubble.getByTestId('thinking-title')).toHaveText('Reading the question')
    await expect(bubble.getByRole('status')).toHaveText('Thinking…')
    await expect(rows).toHaveCount(0)
    await expect(bubble.getByTestId('thinking-tail')).toHaveText(
      'I check what is being asked and which sources would help.'
    )
    await expect(rows).toHaveCount(0)

    await expect(page.getByText('First, the facts.')).toBeVisible()
    await expect(rows).toHaveCount(1)
    await expect(rows).toHaveText(/^Thought for \d+s/)
    await expect(bubble.getByTestId('thinking-title')).toHaveText('Wrapping up')
    await expect(page.getByTestId('activity-row')).toHaveText('Searched the web')
    expect(
      await page.evaluate(() => {
        const answer = document.querySelector('[data-testid="message-balloon-assistant"]')
        const thinking = document.querySelector('[data-testid="thinking-indicator"]')
        return (
          !!answer &&
          !!thinking &&
          (answer.compareDocumentPosition(thinking) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
        )
      })
    ).toBe(true)

    await expect(page.getByTestId('message-balloon-assistant')).toContainText(
      'Here is my answer after musing.'
    )
    await expect(bubble).toHaveCount(0)
    await expect(rows).toHaveCount(1)
    await expect(rows).toHaveText(/^Thought for \d+s/)
    await expect(page.getByTestId('activity-row')).toHaveText('Searched the web')
  })

  test('stopping while it reasons clears the bubble and keeps the Thought row', async ({
    page,
  }) => {
    await muse(page)
    await expect(page.getByTestId('thinking-title')).toHaveText('Reading the question')
    await page.getByRole('button', { name: 'Stop response' }).click()

    await expect(page.getByRole('button', { name: 'Send message' })).toBeVisible()
    await expect(page.getByTestId('thinking-indicator')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Thought for \d+s$/ })).toBeVisible()
  })

  test('has no page-level horizontal scroll at 375 px while the reasoning streams', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await muse(page)
    const tail = page.getByTestId('thinking-tail')
    await expect(tail).toHaveText(/which sources would help/)
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }))
    expect(widths.scroll).toBe(widths.client)
    const box = await page.getByTestId('thinking-indicator').boundingBox()
    expect(box!.x + box!.width).toBeLessThanOrEqual(375)
  })
})

test.describe('follow-up thinking in the previous balloon', () => {
  test.beforeEach(async ({ page }) => {
    await clearFirestore()
    await signIn(page)
  })

  async function send(page: Page, text: string) {
    await page.getByPlaceholder('Message...').fill(text)
    await page.getByRole('button', { name: 'Send message' }).click()
  }

  async function reply(page: Page, prompt: string, last: string) {
    await send(page, prompt)
    await expect(page.getByText(last)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Send message' })).toBeVisible()
  }

  async function precedes(first: Locator, second: Locator) {
    const other = await second.elementHandle()
    return first.evaluate(
      (a, b) => !!b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      other
    )
  }

  async function insideList(page: Page, target: Locator) {
    const list = await page.getByTestId('message-list').boundingBox()
    const box = await target.boundingBox()
    return !!list && !!box && box.y >= list.y && box.y + box.height <= list.y + list.height
  }

  async function overlapsList(page: Page, target: Locator) {
    const list = await page.getByTestId('message-list').boundingBox()
    const box = await target.boundingBox()
    return !!list && !!box && box.y < list.y + list.height && box.y + box.height > list.y
  }

  test('shows the thinking inside the diagram balloon, then hands over to the new reply', async ({
    page,
  }) => {
    await reply(page, '/diagram Show the flow', 'Charts need data first.')
    const diagramBalloon = page.getByTestId('message-balloon-assistant').last()
    await send(page, '/muse What changed in rents?')

    const inside = diagramBalloon.getByTestId('thinking-indicator')
    await expect(inside.getByRole('status')).toHaveText('Thinking…')
    await expect(inside.getByTestId('thinking-title')).toHaveText('Reading the question')
    await expect(page.getByTestId('thinking-indicator')).toHaveCount(1)
    expect(
      await precedes(
        page.getByTestId('hosted-thinking'),
        page.getByTestId('message-balloon-user').last()
      )
    ).toBe(true)
    await expect.poll(() => insideList(page, inside)).toBe(true)
    await expect
      .poll(() => insideList(page, page.getByTestId('message-balloon-user').last()))
      .toBe(true)

    await expect(page.getByText('First, the facts.')).toBeVisible()
    await expect(page.getByTestId('hosted-thinking')).toHaveCount(0)
    await expect(page.getByTestId('reasoning-row')).toHaveText(/^Thought for \d+s/)
    await expect(page.getByText('Here is my answer after musing.')).toBeVisible()
    await expect(page.getByTestId('thinking-indicator')).toHaveCount(0)
  })

  test('shows the thinking inside the table balloon', async ({ page }) => {
    await reply(page, '/table Rents', 'Tokyo is the most expensive.')
    await send(page, '/muse What changed in rents?')
    await expect(
      page.getByTestId('message-balloon-assistant').last().getByTestId('thinking-title')
    ).toHaveText('Reading the question')
  })

  test('keeps the standalone bubble after a reply that ends with Search Suggestions', async ({
    page,
  }) => {
    await reply(page, '/grounded Rents?', 'Rents rose in both cities, faster in Tokyo.')
    await send(page, '/muse What changed in rents?')
    await expect(page.getByTestId('thinking-title')).toHaveText('Reading the question')
    await expect(page.getByTestId('hosted-thinking')).toHaveCount(0)
    expect(
      await precedes(
        page.getByTestId('message-balloon-user').last(),
        page.getByTestId('thinking-indicator')
      )
    ).toBe(true)
  })

  test('has no horizontal scroll at 375 px and keeps the thinking in view', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await reply(page, '/diagram Show the flow', 'Charts need data first.')
    await send(page, '/muse What changed in rents?')
    await expect(page.getByTestId('thinking-tail')).toHaveText(/which sources would help/)
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }))
    expect(widths.scroll).toBe(widths.client)
    await expect.poll(() => insideList(page, page.getByTestId('thinking-indicator'))).toBe(true)
  })

  test('pins the thinking above a long follow-up on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await reply(page, '/diagram Show the flow', 'Charts need data first.')
    const long = Array.from(
      { length: 14 },
      (_, n) => `Line ${n + 1}: here is a longer detail about my situation and what I want to know.`
    ).join('\n')
    await send(page, `/muse ${long}`)
    await expect(page.getByTestId('thinking-tail')).toHaveText(/which sources would help/)
    const hosted = page
      .getByTestId('message-balloon-assistant')
      .first()
      .getByTestId('thinking-indicator')
    await expect(hosted).toHaveCount(1)
    expect(await insideList(page, hosted)).toBe(true)
    expect(await overlapsList(page, page.getByTestId('message-balloon-user').last())).toBe(true)
  })
})
