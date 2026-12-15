import { test, expect } from '@playwright/test'
import { deploy } from '../sw/site'

test.describe('hosting cache headers', () => {
  test.beforeEach(() => deploy('a'))

  for (const path of ['/', '/login', '/index.html', '/sw.js', '/sw-legacy-takeover.js']) {
    test(`${path} is revalidated on every load`, async ({ request }) => {
      const res = await request.get(path)
      expect(res.status()).toBe(200)
      expect(res.headers()['cache-control']).toBe('no-cache')
    })
  }

  test('hashed assets are immutable for a year', async ({ request }) => {
    const html = await (await request.get('/')).text()
    const asset = html.match(/\/assets\/index-[\w-]+\.js/)![0]
    const res = await request.get(asset)
    expect(res.headers()['content-type']).toContain('javascript')
    expect(res.headers()['cache-control']).toBe('public, max-age=31536000, immutable')
  })
})
