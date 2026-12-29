# Deploy compatibility: old clients and the backend

The frontend (Firebase Hosting) and the backend (Cloud Run) deploy separately. For a while after a deploy, some clients still run the previous frontend bundle. This page covers how clients move to a new build and what the backend must keep supporting meanwhile.

## How a client picks up a new frontend

- **Fresh launch or navigation.** The service worker serves navigations network-first, with a 3 s timeout. The first load after a deploy therefore gets the new `index.html` and bundle. Only when the network is slower than 3 s, or offline, does it fall back to the cached shell.
- **A tab or home-screen app that stays open.** The page asks the service worker to check for an update when it becomes visible (at most every 5 minutes) and hourly. It skips the check while offline. A new service worker waits instead of taking over, so the open page keeps its old chunks.
  - **Silent reload:** when no reply is streaming, the composer is empty, and the tab became visible or the app started less than 5 s ago, the page reloads at once.
  - **Otherwise,** a bar above the composer says "A new version of corgi is ready · Reload".
  - Every reload first saves the draft and the open conversation to `sessionStorage`, and restores both on mount.
- **Stale lazy chunk.** If an old page still fails to load a chunk the new deploy removed, the app does one of two things.
  - It reloads once by itself when idle; a `sessionStorage` guard allows at most one automatic reload per 60 s.
  - Otherwise the table, chart or diagram shows a "Reload to show it" card instead of blanking the app.
- **Offline or a stalled network.** The service worker (`frontend/sw/sw.ts`, built with vite-plugin-pwa `injectManifest`) gives each navigation 3 s on the network. When it fails or takes longer, it serves the active worker's own precached `index.html` (`matchPrecache`). There is no runtime HTML cache, so it never returns HTML from an older build whose hashed assets are gone.
- **Caching on Firebase Hosting** (`firebase.json`):
  - `/assets/**` is `public, max-age=31536000, immutable`, because file names are content-hashed;
  - `/`, `/login`, `/index.html` and `/sw.js` are `no-cache`.

### The switch from the old service worker

The first deploy of this setup behaves like before: load 1 after the deploy still runs the old bundle, and load 2 runs the new one.

- A new service worker cannot replace the old autoUpdate one by waiting. The old worker serves its precached `index.html` cache-first, and the waiting worker would only activate once every tab is closed.
- So the new `sw.js` writes a `corgi-sw-prompt-v1` marker to Cache Storage on activate.
- On install, a new worker that finds no marker (the active worker predates prompt mode) calls `skipWaiting()` once.
- From the next deploy, the marker exists and the full flow above applies.

Clearing site data removes the marker as well, which only causes one more immediate takeover.

## Rule for backend changes: one release of backward compatibility

The server cannot assume every client runs the newest bundle. The #66 incident is the example. The backend stopped sending the `progress` SSE event when `GENUI_ACTIVITY=true`. Clients still on the pre-#66 bundle needed that event to show "Thinking…", so they showed nothing for the whole 7–9 s wait.

When a backend change drops or renames an SSE event, or changes its shape:

1. **Release N:** send the new event and keep sending the old one, unchanged, alongside it. The current frontend ignores events it does not use (`dispatch` in `frontend/src/api.ts`).
2. **Release N+1, at the earliest:** remove the old event. Do this only after the frontend that no longer needs it has been deployed, and after a release has passed.
3. Before removing it, check the Cloud Run logs for old clients. Every `/api` request logs a JSON line `{"severity":"INFO","event":"api request","clientBuild":"<sha>"}` from the `X-Corgi-Build` header. Query by `jsonPayload.clientBuild` for builds older than the one that stopped using the event.

The same rule applies to request fields the backend starts requiring, and to response fields the frontend reads.

The backend does not reject old clients. The build id is for observing skew, not for gating.

## Checking which build a device runs

The sidebar footer shows `Build <short sha>` under the name: bottom left from 1024px wide, and in the conversations drawer (the "Open conversations" button) below that. Compare it with the commit of the latest frontend deploy.
