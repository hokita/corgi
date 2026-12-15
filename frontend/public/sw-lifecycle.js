const PROMPT_MARKER = 'corgi-sw-prompt-v1'
const PAGES_CACHE = 'pages'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.has(PROMPT_MARKER).then((activeWorkerPrompts) => {
      if (!activeWorkerPrompts) return self.skipWaiting()
    })
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all([caches.open(PROMPT_MARKER), caches.delete(PAGES_CACHE)]))
})
