# corgi

Personal AI chat app backed by Gemini, built on GCP and Firebase.

## Stack

| Layer | Tech |
|---|---|
| Frontend | React 18, Vite, TypeScript, Tailwind CSS v4, Firebase Auth |
| Backend | Node.js 26, Express, TypeScript |
| AI | Gemini via `@google/genai` (API `v1beta`) — `gemini-3.6-flash` for chat, `gemini-2.5-flash-lite` for titles and suggestions (see `backend/src/providers/gemini/config.ts`) |
| Storage | Firestore (conversation history) |
| Hosting | Firebase Hosting (frontend) + Cloud Run (backend) |

## Project structure

```
corgi/
├── frontend/   # React PWA
├── backend/    # Express API
├── e2e/        # Playwright tests against Firebase emulators
├── docs/       # Deploy, monitoring and eval notes, current plans
└── scripts/    # Cloud Logging metric setup (genui-metrics.sh)
```

## Local development

**Backend**

```sh
cd backend
cp .env.example .env   # fill in values
npm install
npm run dev            # starts on :8080
```

**Frontend**

```sh
cd frontend
npm install
npm run dev            # starts on :5173
```

## Tests

```sh
cd backend && npm test
cd frontend && npm test
```

Both packages run Vitest; CI runs lint, typecheck, and tests on every PR.

`cd e2e && npm test` runs Playwright in two projects. `dev` runs against the Vite dev server. `sw` builds the app twice, serves the builds with the Firebase Hosting emulator, and swaps them to test service-worker updates. Both need Java 25 (CI uses Temurin 25): Playwright starts `firebase emulators:start --project demo-corgi-e2e --only auth,firestore` itself, so no Firebase project or API key is used.

## Deploy

Pushing to `main` runs [`ci.yml`](.github/workflows/ci.yml); once every CI job passes it calls the deploys for what changed. [`backend.yml`](.github/workflows/backend.yml) builds the image and deploys Cloud Run service `corgi-backend` when `backend/**` changes. [`frontend.yml`](.github/workflows/frontend.yml) deploys Firebase Hosting when `frontend/**`, `backend/src/ui/shared/**` or the Firebase config changes. Production env values are in those workflows; backend secrets (`ALLOWED_EMAIL`, `GEMINI_API_KEY`, the Langfuse keys) come from Secret Manager.

Backend changes must stay compatible with the previous frontend for one release, and clients pick up new frontends through the service worker. See [`docs/deploy-compat.md`](docs/deploy-compat.md).

## Environment variables (backend)

| Variable | Description |
|---|---|
| `ALLOWED_EMAIL` | Google account allowed to use the app |
| `GEMINI_API_KEY` | Gemini API key from Google AI Studio |
| `FIREBASE_PROJECT_ID` | Firebase project ID |
| `FRONTEND_URL` | Frontend origin for CORS |
| `LANGFUSE_PUBLIC_KEY` | Langfuse public key (optional — tracing is disabled without it) |
| `LANGFUSE_SECRET_KEY` | Langfuse secret key (optional — tracing is disabled without it) |
| `LANGFUSE_BASE_URL` | Langfuse host, e.g. `https://cloud.langfuse.com` |
| `LANGFUSE_TRACING_ENVIRONMENT` | Trace environment tag: `development` locally, `production` on Cloud Run |
| `PORT` | Listen port, default `8080` |
| `AGENT_MAX_STEPS` | Most model steps per turn. Unset: a fixed two-pass turn that ignores `AGENT_TURN_DEADLINE_MS`, `GENUI_UI_COMPONENTS` and the output-mode variables |
| `AGENT_TURN_DEADLINE_MS` | Turn time limit, default `90000` |
| `GENUI_UI_COMPONENTS` | Generative UI components offered to the model, comma-separated from `table,chart,diagram,sequence,flashcards` |
| `GENUI_OUTPUT_MODES` | Output modes besides `tools`: `openui`, `a2ui` |
| `GENUI_OPENUI_LIBRARY` | `chat` gives OpenUI mode its component library |
| `GENUI_A2UI_CATALOG` | `basic` gives A2UI mode the basic catalog |
| `GENUI_PROTOCOL_V2` | `true` streams protocol 2 events to clients that ask for it |
| `GENUI_ACTIVITY` | `true` sends activity events instead of progress text (protocol 2 only) |
| `GENUI_REASONING` | `true` streams reasoning summaries |
| `GENUI_SOURCES` | `true` sends search sources (protocol 2 only) |

## Environment variables (frontend)

| Variable | Description |
|---|---|
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID` | Firebase web app config |
| `VITE_API_URL` | Backend origin; empty means the same origin |
| `VITE_GENUI_OUTPUT_MODES` | Output modes the picker offers besides `tools` |
| `VITE_GENUI_OPENUI_LIBRARY` | `chat` renders OpenUI library components; match the backend |
| `VITE_GENUI_A2UI_CATALOG` | `basic` renders the A2UI basic catalog; match the backend |
