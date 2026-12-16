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
    const balloon = page.getByTestId('message-balloon-assistant')
    await expect(balloon).toHaveCount(1)
    await expect(balloon.getByRole('status')).toHaveText('Thinking…')

    await expect(balloon).toHaveText('Here is my answer after pondering.')
    await expect(balloon).toHaveCount(1)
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

  test("streams the reasoning inside the first turn's balloon, then hands it to the Thought row", async ({
    page,
  }) => {
    await muse(page)
    const balloon = page.getByTestId('message-balloon-assistant')
    const bubble = balloon.getByTestId('thinking-indicator')
    const rows = balloon.getByTestId('reasoning-row')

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
    await expect(balloon.getByTestId('activity-row')).toHaveText('Searched the web')
    await expect(balloon).toHaveCount(1)
    expect(await balloon.evaluate((b) => b.lastElementChild?.getAttribute('data-testid'))).toBe(
      'thinking-indicator'
    )

    await expect(balloon).toContainText('Here is my answer after musing.')
    await expect(bubble).toHaveCount(0)
    await expect(balloon).toHaveCount(1)
    await expect(rows).toHaveCount(1)
    await expect(rows).toHaveText(/^Thought for \d+s/)
    await expect(balloon.getByTestId('activity-row')).toHaveText('Searched the web')
  })

  test('stopping while it reasons keeps a Thought-only balloon, live and after a reload', async ({
    page,
  }) => {
    await muse(page)
    await expect(page.getByTestId('thinking-title')).toHaveText('Reading the question')
    await page.getByRole('button', { name: 'Stop response' }).click()

    await expect(page.getByRole('button', { name: 'Send message' })).toBeVisible()
    await expect(page.getByTestId('thinking-indicator')).toHaveCount(0)
    const balloon = page.getByTestId('message-balloon-assistant')
    await expect(balloon).toHaveCount(1)
    await expect(balloon.getByRole('button', { name: /^Thought for \d+s$/ })).toBeVisible()

    await expect(async () => {
      await page.reload()
      await page.getByRole('button', { name: 'Toggle menu' }).click()
      await page.locator('[data-testid^="conversation-row-"]').first().click()
      await expect(page.getByTestId('message-balloon-user')).toHaveText(
        '/muse What changed in rents?'
      )
      await expect(balloon.getByRole('button', { name: /^Thought for \d+s$/ })).toBeVisible({
        timeout: 1000,
      })
    }).toPass({ timeout: 15_000 })
    await expect(balloon).toHaveCount(1)
    await expect(balloon.getByTestId('assistant-text')).toHaveCount(0)
    await expect(page.getByTestId('thinking-indicator')).toHaveCount(0)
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

test.describe('one balloon per reply', () => {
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

  function afterFollowUp(page: Page) {
    return page.locator(
      '[data-testid="message-list"] > :last-child [data-testid="message-balloon-assistant"]'
    )
  }

  async function balloonShape(page: Page) {
    return page
      .getByTestId('message-balloon-assistant')
      .evaluateAll((balloons) =>
        balloons.map((b) =>
          [...b.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid'))
        )
      )
  }

  test('opens a new balloon under the follow-up after a diagram reply and answers in it', async ({
    page,
  }) => {
    await reply(page, '/diagram Show the flow', 'Charts need data first.')
    const diagramBalloon = page.getByTestId('message-balloon-assistant').first()
    await send(page, '/muse What changed in rents?')

    const balloon = afterFollowUp(page)
    await expect(balloon.getByRole('status')).toHaveText('Thinking…')
    await expect(balloon.getByTestId('thinking-title')).toHaveText('Reading the question')
    await expect(diagramBalloon.getByTestId('thinking-indicator')).toHaveCount(0)
    expect(await precedes(page.getByTestId('message-balloon-user').last(), balloon)).toBe(true)
    await expect.poll(() => insideList(page, balloon.getByTestId('thinking-indicator'))).toBe(true)

    await expect(balloon.getByText('First, the facts.')).toBeVisible()
    await expect(balloon).toHaveCount(1)
    await expect(balloon.getByTestId('reasoning-row')).toHaveText(/^Thought for \d+s/)
    await expect(balloon.getByTestId('activity-row')).toHaveText('Searched the web')

    await expect(balloon.getByText('Here is my answer after musing.')).toBeVisible()
    await expect(page.getByTestId('thinking-indicator')).toHaveCount(0)
    await expect(balloon).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Send message' })).toBeVisible()
    await expect
      .poll(() =>
        page
          .getByTestId('message-list')
          .evaluate((list) => list.scrollHeight - list.clientHeight - list.scrollTop)
      )
      .toBeLessThanOrEqual(1)
    await balloon.getByRole('button', { name: /^Thought for \d+s$/ }).click()
    await expect(balloon.getByText('I check what is being asked')).toBeVisible()
  })

  test("keeps Google's sources outside the balloons and continues after them", async ({ page }) => {
    await reply(page, '/grounded-chart Rents?', 'Tokyo rose fastest.')
    const balloons = page.getByTestId('message-balloon-assistant')
    await expect(balloons).toHaveCount(2)
    await expect(balloons.first().getByTestId('reasoning-row')).toHaveCount(1)
    await expect(balloons.first().getByTestId('activity-row')).toHaveText('Searched the web')
    await expect(balloons.first().getByTestId('assistant-text')).toHaveText(
      'Rents rose in both cities, faster in Tokyo.'
    )
    await expect(balloons.getByTestId('sources')).toHaveCount(0)
    const suggestions = page.getByRole('region', { name: 'Google Search Suggestions' })
    await expect(suggestions).toBeVisible()
    expect(await precedes(balloons.first(), page.getByTestId('sources'))).toBe(true)
    expect(await precedes(suggestions, balloons.nth(1))).toBe(true)
    await expect(balloons.nth(1).getByTestId('chart-card')).toBeVisible()
  })

  test('keeps the end of a long follow-up and the thinking in view on a phone', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await reply(page, '/diagram Show the flow', 'Charts need data first.')
    const long = Array.from(
      { length: 14 },
      (_, n) => `Line ${n + 1}: here is a longer detail about my situation and what I want to know.`
    ).join('\n')
    await send(page, `/muse ${long}`)
    const thinking = afterFollowUp(page).getByTestId('thinking-indicator')
    await expect(thinking.getByTestId('thinking-tail')).toHaveText(/which sources would help/)
    await expect.poll(() => insideList(page, thinking)).toBe(true)
    const followUp = page.getByTestId('message-balloon-user').last()
    const list = await page.getByTestId('message-list').boundingBox()
    const box = await followUp.boundingBox()
    expect(box!.y + box!.height).toBeLessThanOrEqual(list!.y + list!.height)
    expect(box!.y + box!.height).toBeGreaterThan(list!.y)
  })

  test('has no horizontal scroll at 375 px while a follow-up thinks', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await reply(page, '/diagram Show the flow', 'Charts need data first.')
    await send(page, '/muse What changed in rents?')
    await expect(page.getByTestId('thinking-tail')).toHaveText(/which sources would help/)
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }))
    expect(widths.scroll).toBe(widths.client)
  })

  test('renders a reopened chat with the same balloons as live', async ({ page }) => {
    await reply(page, '/diagram Show the flow', 'Charts need data first.')
    await reply(page, '/muse What changed in rents?', 'Here is my answer after musing.')
    const live = await balloonShape(page)
    expect(live).toHaveLength(2)

    await page.getByRole('button', { name: 'New chat', exact: true }).click()
    await page.getByRole('button', { name: 'Toggle menu' }).click()
    await page.locator('[data-testid^="conversation-row-"]').first().click()
    await expect(page.getByText('Here is my answer after musing.')).toBeVisible()
    await expect(page.getByTestId('diagram-card')).toBeVisible()
    expect(await balloonShape(page)).toEqual(live)
  })
})
