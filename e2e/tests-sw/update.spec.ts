import { test, expect } from '@playwright/test'
import { clearFirestore } from '../fixtures/firestore'
import { deploy, openControlled, runningBuild } from '../sw/site'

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
})
