import { describe, it, expect, vi, beforeEach } from 'vitest'
import { handlePreloadError, PRELOAD_RELOAD_KEY } from './preloadError'

function preloadEvent() {
  return new Event('vite:preloadError', { cancelable: true })
}

beforeEach(() => sessionStorage.clear())

describe('handlePreloadError', () => {
  it('reloads once and prevents the error when idle', () => {
    const reload = vi.fn()
    const event = preloadEvent()
    handlePreloadError(event, {
      canReload: () => true,
      reload,
      storage: sessionStorage,
      now: 1_000,
    })
    expect(reload).toHaveBeenCalledOnce()
    expect(event.defaultPrevented).toBe(true)
    expect(sessionStorage.getItem(PRELOAD_RELOAD_KEY)).toBe('1000')
  })

  it('does not reload again within 60 s, so a broken deploy cannot loop', () => {
    sessionStorage.setItem(PRELOAD_RELOAD_KEY, '1000')
    const reload = vi.fn()
    const event = preloadEvent()
    handlePreloadError(event, {
      canReload: () => true,
      reload,
      storage: sessionStorage,
      now: 60_999,
    })
    expect(reload).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it('reloads again after 60 s', () => {
    sessionStorage.setItem(PRELOAD_RELOAD_KEY, '1000')
    const reload = vi.fn()
    handlePreloadError(preloadEvent(), {
      canReload: () => true,
      reload,
      storage: sessionStorage,
      now: 61_000,
    })
    expect(reload).toHaveBeenCalledOnce()
  })

  it('does not reload while busy and leaves the error to the boundary', () => {
    const reload = vi.fn()
    const event = preloadEvent()
    handlePreloadError(event, {
      canReload: () => false,
      reload,
      storage: sessionStorage,
      now: 1_000,
    })
    expect(reload).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
    expect(sessionStorage.getItem(PRELOAD_RELOAD_KEY)).toBeNull()
  })
})
