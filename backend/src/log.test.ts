import { afterEach, describe, expect, it, vi } from 'vitest'
import { log } from './log'

afterEach(() => {
  vi.restoreAllMocks()
})

function lineOf(spy: { mock: { calls: unknown[][] } }): Record<string, unknown> {
  expect(spy.mock.calls).toHaveLength(1)
  return JSON.parse(String(spy.mock.calls[0][0])) as Record<string, unknown>
}

describe('log', () => {
  it('writes one JSON line with the severity, the event and its fields at the top level', () => {
    const out = vi.spyOn(console, 'log').mockImplementation(() => {})
    log.info('genui.turn', { mode: 'tools', steps: 1 })
    expect(lineOf(out)).toEqual({ severity: 'INFO', event: 'genui.turn', mode: 'tools', steps: 1 })
  })

  it('writes warnings and errors to stderr with their severity', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    log.warn('agent.truncated')
    log.error('tools.failed', { tool: 'save' })
    expect(err.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
      { severity: 'WARNING', event: 'agent.truncated' },
      { severity: 'ERROR', event: 'tools.failed', tool: 'save' },
    ])
  })

  it('keeps the name, message and stack of an error field', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failure = new TypeError('boom')
    log.error('title.failed', { error: failure })
    expect(lineOf(err).error).toEqual({
      name: 'TypeError',
      message: 'boom',
      stack: failure.stack,
    })
  })

  it('writes a thrown value that is not an Error as it is', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    log.error('stream.failed', { error: 'plain text' })
    expect(lineOf(err).error).toBe('plain text')
  })
})
