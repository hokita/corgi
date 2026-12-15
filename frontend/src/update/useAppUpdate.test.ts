import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useAppUpdate } from './useAppUpdate'
import type { AppUpdateOptions } from './useAppUpdate'
import type { UpdateHandlers, UpdateSource } from './swClient'

function fakeSource(hasWaiting = true) {
  let handlers: UpdateHandlers | undefined
  const source: UpdateSource & {
    ready: () => void
    controllerChanged: () => void
  } = {
    start: vi.fn((h: UpdateHandlers) => {
      handlers = h
      return vi.fn()
    }),
    check: vi.fn(() => Promise.resolve()),
    activate: vi.fn(() => hasWaiting),
    ready: () => act(() => handlers!.onUpdateReady()),
    controllerChanged: () => act(() => handlers!.onControllerChange()),
  }
  return source
}

let clock = 0
let online = true

function setup(overrides: Partial<AppUpdateOptions> = {}) {
  const source = fakeSource()
  const reload = vi.fn()
  const options: AppUpdateOptions = {
    source,
    isBusy: () => false,
    beforeReload: vi.fn(),
    reload,
    now: () => clock,
    ...overrides,
  }
  const hook = renderHook(() => useAppUpdate(options))
  return { source: (options.source ?? source) as ReturnType<typeof fakeSource>, reload, hook }
}

function becomeVisible(at: number) {
  clock = at
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

beforeEach(() => {
  clock = 0
  online = true
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  sessionStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('useAppUpdate', () => {
  it('starts the update source once', () => {
    const { source } = setup()
    expect(source.start).toHaveBeenCalledOnce()
  })

  it('reloads silently when an update is ready within 5 s of start and the app is idle', () => {
    const { source, reload, hook } = setup()
    clock = 4_000
    source.ready()
    expect(source.activate).toHaveBeenCalledOnce()
    expect(reload).not.toHaveBeenCalled()
    source.controllerChanged()
    expect(reload).toHaveBeenCalledOnce()
    expect(hook.result.current.updateReady).toBe(false)
  })

  it('shows the bar and does not reload while sending', () => {
    const { source, reload, hook } = setup({ isBusy: () => true })
    source.ready()
    expect(hook.result.current.updateReady).toBe(true)
    expect(source.activate).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  it('shows the bar when the update arrives more than 5 s after start without a visibility change', () => {
    const { source, reload, hook } = setup()
    clock = 5_000
    source.ready()
    expect(hook.result.current.updateReady).toBe(true)
    expect(source.activate).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
  })

  it('reloads when the tab becomes visible while an update is pending and the app is idle', () => {
    const { source, hook } = setup()
    clock = 10_000
    source.ready()
    expect(hook.result.current.updateReady).toBe(true)
    becomeVisible(20_000)
    expect(source.activate).toHaveBeenCalledOnce()
  })

  it('keeps the bar when the tab becomes visible but the composer has a draft', () => {
    let draft = ''
    const { source, hook } = setup({ isBusy: () => draft.trim() !== '' })
    clock = 10_000
    source.ready()
    draft = 'half a thought'
    becomeVisible(20_000)
    expect(source.activate).not.toHaveBeenCalled()
    expect(hook.result.current.updateReady).toBe(true)
  })

  it('treats an update found within 5 s of becoming visible as just visible', () => {
    const { source, hook } = setup()
    becomeVisible(100_000)
    clock = 103_000
    source.ready()
    expect(source.activate).toHaveBeenCalledOnce()
    expect(hook.result.current.updateReady).toBe(false)
  })

  it('checks for an update on visibility at most once per 5 minutes', () => {
    const { source } = setup()
    becomeVisible(0)
    becomeVisible(60_000)
    becomeVisible(301_000)
    expect(source.check).toHaveBeenCalledTimes(2)
  })

  it('does not check when the tab becomes hidden', () => {
    const { source } = setup()
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    becomeVisible(0)
    expect(source.check).not.toHaveBeenCalled()
  })

  it('checks hourly', () => {
    vi.useFakeTimers()
    const { source } = setup()
    act(() => {
      vi.advanceTimersByTime(3_600_000)
    })
    expect(source.check).toHaveBeenCalledOnce()
  })

  it('skips checks while offline', () => {
    vi.useFakeTimers()
    online = false
    const { source } = setup()
    becomeVisible(0)
    act(() => {
      vi.advanceTimersByTime(3_600_000)
    })
    expect(source.check).not.toHaveBeenCalled()
  })

  it('a controllerchange from another tab shows the bar when busy, without reloading', () => {
    const { source, reload, hook } = setup({ isBusy: () => true })
    source.controllerChanged()
    expect(hook.result.current.updateReady).toBe(true)
    expect(reload).not.toHaveBeenCalled()
  })

  it('a controllerchange from another tab reloads an idle tab that just became visible', () => {
    const { source, reload } = setup()
    clock = 60_000
    source.controllerChanged()
    expect(reload).not.toHaveBeenCalled()
    becomeVisible(70_000)
    expect(reload).toHaveBeenCalledOnce()
    expect(source.activate).not.toHaveBeenCalled()
  })

  it('reloadNow saves the page state and waits for the new worker to take control', () => {
    const beforeReload = vi.fn()
    const { source, reload, hook } = setup({ isBusy: () => true, beforeReload })
    source.ready()
    act(() => hook.result.current.reloadNow())
    expect(beforeReload).not.toHaveBeenCalled()
    expect(source.activate).toHaveBeenCalledOnce()
    expect(reload).not.toHaveBeenCalled()
    source.controllerChanged()
    expect(beforeReload).toHaveBeenCalledOnce()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('a silent reload saves the page state when the new worker takes control', () => {
    const beforeReload = vi.fn()
    const { source } = setup({ beforeReload })
    source.ready()
    source.controllerChanged()
    expect(beforeReload).toHaveBeenCalledOnce()
  })

  it('reloadNow reloads at once when no waiting worker is left', () => {
    const source = fakeSource(false)
    const { reload, hook } = setup({ source, isBusy: () => true })
    source.ready()
    act(() => hook.result.current.reloadNow())
    expect(reload).toHaveBeenCalledOnce()
  })

  it('does nothing without a service worker', () => {
    const { hook } = setup({ source: null })
    expect(hook.result.current.updateReady).toBe(false)
  })

  it('stops the source and the timers on unmount', () => {
    vi.useFakeTimers()
    const { source, hook } = setup()
    const stop = vi.mocked(source.start).mock.results[0].value
    hook.unmount()
    expect(stop).toHaveBeenCalledOnce()
    act(() => {
      vi.advanceTimersByTime(3_600_000)
    })
    becomeVisible(0)
    expect(source.check).not.toHaveBeenCalled()
  })

  it('reloads on vite:preloadError when idle, saving the page state first', () => {
    const beforeReload = vi.fn()
    const { reload } = setup({ beforeReload })
    const event = new Event('vite:preloadError', { cancelable: true })
    act(() => {
      window.dispatchEvent(event)
    })
    expect(event.defaultPrevented).toBe(true)
    expect(beforeReload).toHaveBeenCalledOnce()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('leaves vite:preloadError to the error boundary while busy', () => {
    const { reload } = setup({ isBusy: () => true })
    const event = new Event('vite:preloadError', { cancelable: true })
    act(() => {
      window.dispatchEvent(event)
    })
    expect(event.defaultPrevented).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('handles vite:preloadError even without a service worker', () => {
    const { reload } = setup({ source: null })
    act(() => {
      window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }))
    })
    expect(reload).toHaveBeenCalledOnce()
  })

  it('does not save state when a silent activation is only requested', () => {
    const beforeReload = vi.fn()
    const { source, reload } = setup({ beforeReload })
    source.ready()
    expect(source.activate).toHaveBeenCalledOnce()
    expect(beforeReload).not.toHaveBeenCalled()
    source.controllerChanged()
    expect(beforeReload).toHaveBeenCalledOnce()
    expect(beforeReload.mock.invocationCallOrder[0]).toBeLessThan(
      reload.mock.invocationCallOrder[0]
    )
  })

  it('a silent activation that completes after the app became busy shows the bar instead', () => {
    let busy = false
    const beforeReload = vi.fn()
    const { source, reload, hook } = setup({ isBusy: () => busy, beforeReload })
    source.ready()
    expect(source.activate).toHaveBeenCalledOnce()
    busy = true
    source.controllerChanged()
    expect(reload).not.toHaveBeenCalled()
    expect(beforeReload).not.toHaveBeenCalled()
    expect(hook.result.current.updateReady).toBe(true)
  })

  it('after an aborted silent activation, Reload still reloads', () => {
    let busy = false
    const beforeReload = vi.fn()
    const { source, reload, hook } = setup({ isBusy: () => busy, beforeReload })
    source.ready()
    busy = true
    source.controllerChanged()
    act(() => hook.result.current.reloadNow())
    expect(beforeReload).toHaveBeenCalledOnce()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('an explicit Reload reloads on controllerchange even while busy, saving state just before', () => {
    const beforeReload = vi.fn()
    const { source, reload, hook } = setup({ isBusy: () => true, beforeReload })
    source.ready()
    act(() => hook.result.current.reloadNow())
    expect(beforeReload).not.toHaveBeenCalled()
    source.controllerChanged()
    expect(beforeReload).toHaveBeenCalledOnce()
    expect(reload).toHaveBeenCalledOnce()
  })
})
