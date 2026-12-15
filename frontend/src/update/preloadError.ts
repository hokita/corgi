export const PRELOAD_RELOAD_KEY = 'corgi:preload-reload-at'
export const PRELOAD_RELOAD_GUARD_MS = 60_000

export interface PreloadErrorDeps {
  canReload: () => boolean
  reload: () => void
  storage: Storage
  now: number
}

export function handlePreloadError(event: Event, deps: PreloadErrorDeps): void {
  if (!deps.canReload()) return
  const last = Number(deps.storage.getItem(PRELOAD_RELOAD_KEY) ?? Number.NEGATIVE_INFINITY)
  if (deps.now - last < PRELOAD_RELOAD_GUARD_MS) return
  deps.storage.setItem(PRELOAD_RELOAD_KEY, String(deps.now))
  event.preventDefault()
  deps.reload()
}
