import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from 'vitest'
import type { MockInstance } from 'vitest'
import request from 'supertest'
import express from 'express'
import { localServers } from '../testing/serveLocally'
import { clientBuildLogger } from './clientBuild'

const appHandler = express()
appHandler.use(clientBuildLogger)
appHandler.get('/x', (_req, res) => res.json({ ok: true }))

afterEach(() => {
  vi.restoreAllMocks()
})

function loggedLines(spy: MockInstance<typeof console.log>) {
  return spy.mock.calls.map((call) => JSON.parse(String(call[0])))
}

const { serve, closeAll } = localServers()
let app: string

beforeAll(async () => {
  app = await serve(appHandler)
})

afterAll(closeAll)

describe('clientBuildLogger', () => {
  it('logs method, path and X-Corgi-Build as one JSON line', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const res = await request(app).get('/x').set('X-Corgi-Build', 'abc1234')
    expect(res.status).toBe(200)
    expect(loggedLines(log)).toEqual([
      { severity: 'INFO', event: 'api request', method: 'GET', path: '/x', clientBuild: 'abc1234' },
    ])
  })

  it('logs unknown when the header is missing', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await request(app).get('/x')
    expect(loggedLines(log)[0].clientBuild).toBe('unknown')
  })

  it('does not log a query string', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await request(app).get('/x?token=secret')
    expect(loggedLines(log)[0].path).toBe('/x')
  })
})
