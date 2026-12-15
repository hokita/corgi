import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NAVIGATION_TIMEOUT_MS, navigateWithShellFallback } from './navigation'

const request = new Request('http://corgi.test/')
const page = new Response('network page')
const shellPage = new Response('precached shell')

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

function never<T>(): Promise<T> {
  return new Promise<T>(() => {})
}

describe('navigateWithShellFallback', () => {
  it('waits 3 s for the network', () => {
    expect(NAVIGATION_TIMEOUT_MS).toBe(3_000)
  })

  it('returns the network page when it arrives before the timeout', async () => {
    const shell = vi.fn(() => Promise.resolve(shellPage))
    const result = navigateWithShellFallback(request, {
      fetch: () => Promise.resolve(page),
      shell,
      timeoutMs: 3_000,
    })
    await expect(result).resolves.toBe(page)
    expect(shell).not.toHaveBeenCalled()
  })

  it('returns the precached shell when the network stalls past the timeout', async () => {
    const result = navigateWithShellFallback(request, {
      fetch: never,
      shell: () => Promise.resolve(shellPage),
      timeoutMs: 3_000,
    })
    await vi.advanceTimersByTimeAsync(2_999)
    let settled = false
    void result.then(() => {
      settled = true
    })
    await Promise.resolve()
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await expect(result).resolves.toBe(shellPage)
  })

  it('returns the precached shell at once when the network fails', async () => {
    const result = navigateWithShellFallback(request, {
      fetch: () => Promise.reject(new TypeError('Failed to fetch')),
      shell: () => Promise.resolve(shellPage),
      timeoutMs: 3_000,
    })
    await expect(result).resolves.toBe(shellPage)
  })

  it('keeps waiting for the network when there is no shell', async () => {
    let arrive: (response: Response) => void = () => {}
    const result = navigateWithShellFallback(request, {
      fetch: () => new Promise<Response>((resolve) => (arrive = resolve)),
      shell: () => Promise.resolve(undefined),
      timeoutMs: 3_000,
    })
    await vi.advanceTimersByTimeAsync(3_000)
    arrive(page)
    await expect(result).resolves.toBe(page)
  })

  it('returns a network error when the network fails and there is no shell', async () => {
    const result = navigateWithShellFallback(request, {
      fetch: () => Promise.reject(new TypeError('Failed to fetch')),
      shell: () => Promise.resolve(undefined),
      timeoutMs: 3_000,
    })
    await expect(result).resolves.toHaveProperty('type', 'error')
  })

  it('does not leave the timer running after the network answers', async () => {
    await navigateWithShellFallback(request, {
      fetch: () => Promise.resolve(page),
      shell: () => Promise.resolve(shellPage),
      timeoutMs: 3_000,
    })
    expect(vi.getTimerCount()).toBe(0)
  })
})
