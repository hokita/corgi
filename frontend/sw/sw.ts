import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching'
import type { PrecacheEntry } from 'workbox-precaching'
import { registerRoute } from 'workbox-routing'
import { NAVIGATION_TIMEOUT_MS, navigateWithShellFallback } from '../src/sw/navigation'

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<PrecacheEntry | string> }

const PROMPT_MARKER = 'corgi-sw-prompt-v1'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.has(PROMPT_MARKER).then((activeWorkerPrompts) => {
      if (!activeWorkerPrompts) return self.skipWaiting()
    })
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.open(PROMPT_MARKER))
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting()
})

precacheAndRoute(self.__WB_MANIFEST, { directoryIndex: '' })
cleanupOutdatedCaches()

registerRoute(
  ({ request }) => request.mode === 'navigate',
  ({ request }) =>
    navigateWithShellFallback(request, {
      fetch: (navigation) => fetch(navigation),
      shell: () => matchPrecache('index.html'),
      timeoutMs: NAVIGATION_TIMEOUT_MS,
    })
)
