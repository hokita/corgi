import { afterEach, describe, expect, it, vi } from 'vitest'
import { log } from '../log'
import { serviceWorkerUpdateSource } from './swClient'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('serviceWorkerUpdateSource', () => {
  it('logs a failed registration and keeps the app running', async () => {
    vi.stubEnv('DEV', false)
    const failure = new Error('blocked')
    vi.stubGlobal('navigator', {
      serviceWorker: {
        register: vi.fn().mockRejectedValue(failure),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    })
    const error = vi.spyOn(log, 'error').mockImplementation(() => {})
    const source = serviceWorkerUpdateSource()
    source?.start({ onUpdateReady: vi.fn(), onControllerChange: vi.fn() })
    await vi.waitFor(() =>
      expect(error).toHaveBeenCalledWith('sw.registration_failed', { error: failure })
    )
  })
})
