import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { UpdateSource } from './swClient'
import { handlePreloadError } from './preloadError'

export const SILENT_RELOAD_WINDOW_MS = 5_000
export const VISIBLE_CHECK_THROTTLE_MS = 300_000
export const PERIODIC_CHECK_MS = 3_600_000

export interface AppUpdateOptions {
  source: UpdateSource | null
  isBusy: () => boolean
  beforeReload: () => void
  reload?: () => void
  now?: () => number
}

type Pending = 'none' | 'waiting' | 'active'
type Request = 'none' | 'silent' | 'explicit'

function reloadPage() {
  window.location.reload()
}

export function useAppUpdate(options: AppUpdateOptions): {
  updateReady: boolean
  reloadNow: () => void
} {
  const [updateReady, setUpdateReady] = useState(false)
  const latest = useRef(options)
  useLayoutEffect(() => {
    latest.current = options
  })
  const pending = useRef<Pending>('none')
  const requested = useRef<Request>('none')

  const now = useCallback(() => (latest.current.now ?? Date.now)(), [])
  const reload = useCallback(() => (latest.current.reload ?? reloadPage)(), [])

  const reloadWithState = useCallback(() => {
    latest.current.beforeReload()
    reload()
  }, [reload])

  const apply = useCallback(
    (request: Exclude<Request, 'none'>) => {
      if (pending.current === 'waiting' && latest.current.source?.activate()) {
        requested.current = request
        return
      }
      reloadWithState()
    },
    [reloadWithState]
  )

  const reloadNow = useCallback(() => apply('explicit'), [apply])

  const startedAt = useRef<number | null>(null)
  const visibleAt = useRef(-Infinity)

  const trySilent = useCallback(() => {
    if (pending.current === 'none') return
    const lastFresh = Math.max(startedAt.current ?? -Infinity, visibleAt.current)
    if (!latest.current.isBusy() && now() - lastFresh < SILENT_RELOAD_WINDOW_MS) {
      setUpdateReady(false)
      apply('silent')
      return
    }
    setUpdateReady(true)
  }, [apply, now])

  useEffect(() => {
    const { source } = latest.current
    if (!source) return
    startedAt.current = now()
    let lastCheckAt = -Infinity

    function check(force: boolean) {
      if (!navigator.onLine) return
      if (!force && now() - lastCheckAt < VISIBLE_CHECK_THROTTLE_MS) return
      lastCheckAt = now()
      void source!.check()
    }

    const stop = source.start({
      onUpdateReady() {
        pending.current = 'waiting'
        trySilent()
      },
      onControllerChange() {
        const request = requested.current
        requested.current = 'none'
        pending.current = 'active'
        if (request === 'explicit') {
          reloadWithState()
          return
        }
        if (request === 'silent') {
          if (latest.current.isBusy()) setUpdateReady(true)
          else reloadWithState()
          return
        }
        trySilent()
      },
    })

    function onVisibilityChange() {
      if (document.visibilityState !== 'visible') return
      visibleAt.current = now()
      check(false)
      trySilent()
    }

    document.addEventListener('visibilitychange', onVisibilityChange)
    const hourly = window.setInterval(() => check(true), PERIODIC_CHECK_MS)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.clearInterval(hourly)
    }
  }, [now, reloadWithState, trySilent])

  useEffect(() => {
    function onPreloadError(event: Event) {
      handlePreloadError(event, {
        canReload: () => !latest.current.isBusy(),
        reload: reloadWithState,
        storage: window.sessionStorage,
        now: now(),
      })
    }
    window.addEventListener('vite:preloadError', onPreloadError)
    return () => window.removeEventListener('vite:preloadError', onPreloadError)
  }, [now, reloadWithState])

  return { updateReady, reloadNow }
}
