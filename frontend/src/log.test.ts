import { afterEach, describe, expect, it, vi } from 'vitest'
import { log } from './log'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('log', () => {
  it('writes an error as one console line with the event and its fields', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failure = new Error('offline')
    log.error('chat.send_failed', { error: failure })
    expect(error).toHaveBeenCalledOnce()
    expect(error).toHaveBeenCalledWith('chat.send_failed', { error: failure })
  })
})
