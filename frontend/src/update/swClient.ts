import { log } from '../log'
export interface UpdateHandlers {
  onUpdateReady(): void
  onControllerChange(): void
}

export interface UpdateSource {
  start(handlers: UpdateHandlers): () => void
  check(): Promise<void>
  activate(): boolean
}

export function serviceWorkerUpdateSource(url = '/sw.js'): UpdateSource | null {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) return null
  const container = navigator.serviceWorker
  let registration: ServiceWorkerRegistration | undefined

  function watchInstalling(worker: ServiceWorker | null, onUpdateReady: () => void) {
    if (!worker) return
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && container.controller) onUpdateReady()
    })
  }

  return {
    start({ onUpdateReady, onControllerChange }) {
      let stopped = false
      container.addEventListener('controllerchange', onControllerChange)
      container
        .register(url, { scope: '/' })
        .then((reg) => {
          if (stopped) return
          registration = reg
          if (reg.waiting && container.controller) onUpdateReady()
          watchInstalling(reg.installing, onUpdateReady)
          reg.addEventListener('updatefound', () => watchInstalling(reg.installing, onUpdateReady))
        })
        .catch((error: unknown) => log.error('sw.registration_failed', { error }))
      return () => {
        stopped = true
        container.removeEventListener('controllerchange', onControllerChange)
      }
    },

    async check() {
      if (!registration || registration.installing) return
      try {
        const res = await fetch(url, {
          cache: 'no-store',
          headers: { 'cache-control': 'no-cache' },
        })
        if (res.status === 200) await registration.update()
      } catch {
        return
      }
    },

    activate() {
      const waiting = registration?.waiting
      if (!waiting) return false
      waiting.postMessage({ type: 'SKIP_WAITING' })
      return true
    },
  }
}
