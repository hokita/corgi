import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { localServers, serveLocally } from './serveLocally'

const closers: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()))
})

function foreignServer(): Promise<number> {
  const server = http.createServer((_req, res) => res.end('foreign'))
  closers.push(() => new Promise((resolve) => server.close(() => resolve())))
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
  )
}

const ownApp: http.RequestListener = (_req, res) => res.end('own')

describe('serveLocally', () => {
  it('serves the app at a 127.0.0.1 URL', async () => {
    const local = await serveLocally(ownApp)
    closers.push(local.close)
    expect(local.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    expect(await (await fetch(local.url)).text()).toBe('own')
  })

  it('never hands its requests to another server that holds 127.0.0.1 on the same port', async () => {
    const taken = await foreignServer()
    const outcome = await serveLocally(ownApp, taken).then(
      async (local) => {
        closers.push(local.close)
        return (await fetch(local.url)).text()
      },
      (err: NodeJS.ErrnoException) => err.code
    )
    expect(outcome).toBe('EADDRINUSE')
  })
})

describe('localServers', () => {
  it('serves each app at its own 127.0.0.1 URL and closes them all', async () => {
    const pool = localServers()
    const first = await pool.serve(ownApp)
    const second = await pool.serve((_req, res) => res.end('second'))
    expect(await (await fetch(first)).text()).toBe('own')
    expect(await (await fetch(second)).text()).toBe('second')
    await pool.closeAll()
    await expect(fetch(first)).rejects.toThrow()
    await expect(fetch(second)).rejects.toThrow()
  })
})
