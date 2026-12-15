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
