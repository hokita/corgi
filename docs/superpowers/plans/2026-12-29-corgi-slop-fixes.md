# corgi slop fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Status: Approved 2026-12-29: core PRs, decisions as recommended; optional not approved.** Each task is one PR. Core PRs (C1–C11, plus C4b and C12 added on 2026-12-29 by D11 and D12) change no visible behaviour. Optional PRs (O1–O10) change copy, layout or behaviour; they are kept here for reference and are not to be built.

**Goal:** Close the findings of the 2026-12-29 slop audit (unslop-ui, unslop-code, unslop-docs) on corgi main `739b014`.

**Architecture:** Small independent PRs off `main`. Core PRs harden boundaries (zod parsing at every external input), remove workarounds (polling, global `console.info` override, test sleeps), dedupe and clean docs. Optional PRs fix the UI findings screen by screen. Each PR ships through the normal push-to-main deploy (`backend.yml`, `frontend.yml`).

**Tech Stack:** React 18, Vite 6, TypeScript, Tailwind v4 (`@theme` tokens in `frontend/src/index.css`), Express on Node 26, `@google/genai`, Firestore, zod ^4.6.7 (already a dependency of both packages), vitest, Playwright e2e with Firebase emulators.

**Spec:** The 2026-12-29 slop audit report (not in the repo; shared with the owner). Finding IDs below (U = UI, K = code, D = docs) refer to it.

## Global Constraints

- Red/green TDD: every behaviour change starts with a failing test.
- No code comments, no JSDoc prose, no TODO.
- No `as unknown`, `as any`, `!` on untrusted data, `@ts-ignore`, `@ts-expect-error`, lint disables or rule overrides.
- No new file over ~400 lines, no new function over ~40 lines.
- Run `unslop-code` before each PR; run `unslop-ui` (screenshot desktop 1440 and phone 390, before and after) for every optional PR.
- Node `26.15.1` everywhere (`26.15.0` is affected by the December 2026 JSON.parse RCE; https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability).
- Deploys go only through GitHub Actions (`.claude/skills/corgi-deploy/SKILL.md`); never run `gcloud` or `firebase deploy` by hand.
- Per PR, all of these pass: `npm run lint`, `npm run typecheck`, `npm test` in `backend/` and `frontend/`; `npx prettier --check .` in both; e2e suite (`e2e/`, see README "e2e").

## Decisions (recommended answer first; confirm or change before the PR starts)

| # | Question | Recommended | Why | Trade-off |
|---|---|---|---|---|
| D1 | Delete on touch (O2) | Always visible below `lg` | Discoverable, one tap plus the existing confirm dialog | Rows look busier on phones than a long-press/swipe design |
| D2 | Failed chat load (O1) | Inline error in the thread with Try again | The screen stops claiming the chat is empty; retry sits where the content would be | One more state component; the toast no longer fires for this case |
| D3 | Stopped reply (O3) | Text "Stopped", no Continue action | Honest status with no new backend work | User re-asks by typing instead of one tap |
| D4 | Output mode picker and badge (O8) | `localStorage` dev flag | Owner keeps the eval tool in production; users never see it | A user who clears storage loses it; the flag is not secret |
| D5 | Malformed stored message (C3) | Skip it and log a warning | One bad doc must not blank a whole chat | The skipped message is invisible until someone reads the log |
| D6 | Invalid tool arguments (C2) | Return a tool error to the model | The model can correct and retry inside the same turn | A model may loop on a bad call; the existing step limit bounds it |
| D7 | Stale HTML explainers, finished plans and specs (C11) | Delete (git keeps history) | Nobody maintains them and they contradict the code | Explainers would need a rewrite if wanted later |
| D8 | Text separator between agent steps (O4) | `"\n\n"` (new paragraph) | Steps are separate thoughts; Markdown renders a paragraph break | Two short sentences from consecutive steps read as two paragraphs |
| D9 | Notice copy (O9) | Text only, plain sentences | Fixes the jargon without new UI | No "Continue" for truncated replies |
| D10 | firebase-tools version (C1) | Pin e2e to deploy's `15.22.1` | No change to the deploy path | e2e misses v16 emulator changes until a planned upgrade |
| D11 | Test casts for a component outside `UiItem` (`summarize.test.ts`, `contentKinds.test.ts`), found in C4 (decided 2026-12-29) | Parse `EvalRecord` with zod where it is read (`eval/evalIo.ts:26`) and widen the eval item types, in its own PR C4b right after C4 | Root cause over reported exceptions: records on disk can name a component the type does not allow | C4 ships with those 2 casts; C4b is larger than ~60 lines |
| D12 | Backend tests are not typechecked (`backend/tsconfig.json` excludes `**/*.test.ts`; 33 errors on `d33d48e`), found in C4 (decided 2026-12-29) | Extra core PR C12 at the end: typecheck backend tests in CI, fix the errors, failing CI check first | Casts and wrong fakes in tests otherwise go unseen | One more CI step |
| D13 | C8 scope: the plan's clone list against main `783680c` (decided 2026-12-29) | The 6 rows below plus 3 clones not listed before (`parts.ts:308` and `:332` ≈ `:255`, `a2ui/views/Layout.tsx:44` ≈ `:32`); the check counts source only, without tests and fixtures | jscpd as first written counts 99 clones, mostly tests and JSON fixtures; source has 9 | Duplication inside tests stays |
| D14 | C7: `legacy-takeover.spec.ts:54` proves a prompt-mode service worker does not take over by itself, an absence with no event to wait on (decided 2026-12-30) | Keep that one bounded wait, named `NO_SELF_TAKEOVER_WINDOW_MS` for what it proves; replace every other sleep with a condition | A condition would need test-only code in the service worker | The spec still spends 1 s, and a takeover later than that window would go unseen |
| D15 | C5: the two frontend `console.error` calls (`useChatStream.ts`, failed send; `swClient.ts`, failed service worker registration) under the plan's "only log.ts may call console" check (decided 2026-12-30) | Add `frontend/src/log.ts` with the backend's `log.error(event, fields)` shape and use it at both sites; one console file per package | Keeps browser diagnostics, and the registration failure is not swallowed | A second, smaller logger to keep in step with the backend's call shape |
| D16 | C5: shape of the backend log line (decided 2026-12-30) | `{severity, event, ...fields}`; `genui.turn` and `genui.block_failure` keep `event` and every field at the top level; the client build line moves from `message: "api request"` to `event: "api request"` | The log-based metrics filter on `jsonPayload.event` and extract top-level fields, which still match (pinned by tests); `deploy-compat.md` queries `jsonPayload.clientBuild`, which is unchanged | Old `api request` entries have `message`, new ones `event` |
| D17 | C11 image scope: the plan counted 32 unreferenced images in 5 folders; main has 102 in 11, and the D7 deletions leave every image under `docs/` unreferenced (122, 9.4 MB) (decided 2026-12-30) | Delete all 122 and the two 2026-12-13 specs about the deleted 2026-12-12 spec; keep the check as a `node --test` in `.github/scripts` run by the existing CI step | Merged PRs embed these images through `raw.githubusercontent.com` URLs pinned to commit SHAs (checked #102, #104, #106, #112), so they keep working; the repo keeps its CI checks in `.github/scripts` | The images and specs are only in git history |
| D18 | C9 scope: with the production flags in `.env.e2e`, 10 `output-modes.spec.ts` tests failed because the stub answered table commands in OpenUI and A2UI mode only in the flag-off formats (decided 2026-12-30) | The stub picks its table reply by system-prompt mark (`providers/stubTextModeTables.ts`): library `openui-lang` and `<a2ui>` agent variants of `/table`, `/table-broken`, `/table-unclosed`, `/table-html`, legacy variants kept for their unit tests; `output-modes.spec.ts` changes only what the production formats need (the library table's plain numbers, the text-version notice); deleting the legacy formats stays out of scope | e2e now covers the formats production runs | About +150 lines instead of ~30; the flag-off formats lose e2e coverage |
| D19 | C12: 5 of the 35 test type errors were `.at()` and `replaceAll` missing from `backend/tsconfig.json` `lib: ["ES2020"]`, while the runtime is Node 26.15.1 (decided 2026-12-30) | Raise `lib` to `ES2023` (types only; `target` stays `ES2020`) instead of rewriting the tests around an old lib | Root cause: the lib setting was older than every runtime the code runs on; `lib` only changes type checking, so the emitted JavaScript stays the same | Source code may now use ES2021–ES2023 library methods, which Node 26 has |

## Review Focus

1. A Firestore message written by an older build (missing `parts`, unknown `status`) must still load after C3; one bad message must not hide the rest of the chat. Test in C3: `parseMessage` returns `undefined` for a malformed doc and `getMessages` skips it.
2. A model sending tool args of the wrong type (number as string, missing field) must get a tool error back, not crash the turn. Test in C2: `executor('save_english_mistake', { mistake: 3 })` resolves to `{ error: ... }`.
3. Stopping a reply, reloading, then opening the chat must still show "Stopped" (status is persisted, not only client state). Test in O3: a stored message with `status: 'interrupted'` renders the marker.
4. Delete on touch must not trigger on a scroll gesture over the drawer. Test in O2: the button is a separate tap target of at least 44×44 px, and a row tap still selects.
5. The failed-load Retry must not duplicate pending local messages. Test in O1: Retry after a failure calls `getMessages` once and `combine` keeps one copy of each local message.

---

## Core PRs (no visible behaviour change)

### Task C1: CI and toolchain hygiene

Closes K-node, K-prettier, K-firebase-tools, K-dsstore, K-deadconfig.

**Files:**
- Create: `.github/scripts/toolchain-config.test.mjs` (Node version, format check, firebase-tools version, env vars read by the backend, `.DS_Store` ignored)
- Modify: node-version in all five workflows (`ci.yml`, `backend.yml`, `frontend.yml`, `firestore-rules.yml`, `audit-nightly.yml`); `format:check` steps in the `ci.yml` frontend and backend jobs (the pull request CI); `volta.node` in `backend/`, `frontend/`, `e2e/package.json`; `GOOGLE_SEARCH_ENABLED` removed from `backend.yml:73`, `backend/.env.example` and `.claude/skills/corgi-deploy/SKILL.md`; `.gitignore` (`.DS_Store`); `e2e/package.json` firebase-tools `15.22.1`
- Create: `backend/src/scripts/formatJson.ts`, `backend/src/scripts/a2uiCatalogGenerator.ts`; modify the 3 generators in `backend/src/scripts/` so regenerated files pass prettier
- Reformat: the 6 files that fail `prettier --check` today

- [ ] **Step 1:** Run `npx prettier --check .` in `backend/` and `frontend/`. Expected: 6 failures (4 backend, 2 frontend).
- [ ] **Step 2:** Make each generator write prettier-formatted JSON (`await prettier.format(json, { parser: 'json' })`), regenerate, reformat the rest.
- [ ] **Step 3:** Bump Node to `26.15.1` in every workflow and `volta` block (Dockerfile already has it).
- [ ] **Step 4:** Pin `e2e/package.json` firebase-tools to `15.22.1`, the version `frontend.yml:75` deploys with (D10).
- [ ] **Step 5:** Verify: `npx prettier --check .` passes in both; `git ls-files | rg DS_Store` prints nothing; `rg -n GOOGLE_SEARCH_ENABLED .` prints nothing.
- [ ] **Step 6:** Commit `chore: pin Node 26.15.1, check formatting in CI, drop dead config`.

Size: S (~40 lines plus reformat).

### Task C2: Parse tool arguments and external API data with zod

Closes K-cast-tools (`tools/registry.ts:60,92`), K-cast-feeds (`hnCache.ts:13,15`, `anthropicNewsCache.ts:13,15`, `tools/hackernews.ts:29`, `tools/anthropicNews.ts:37`).

**Files:**
- Modify: `backend/src/tools/registry.ts`, `backend/src/tools/hackernews.ts`, `backend/src/tools/anthropicNews.ts`
- Test: `backend/src/tools/registry.test.ts`, `backend/src/tools/hackernews.test.ts`, `backend/src/tools/anthropicNews.test.ts`

**Interfaces:**
- Produces: each tool definition carries `args: z.ZodType<T>`; `createFunctionExecutor` runs `tool.args.safeParse(args)` before `execute` and returns `{ error: 'invalid arguments: <issue path and message>' }` on failure.

- [ ] **Step 1: Write the failing tests**

```ts
it('returns a tool error when save_english_mistake gets the wrong type', async () => {
  const run = createFunctionExecutor(ctx)
  await expect(run('save_english_mistake', { mistake: 3 })).resolves.toEqual({
    error: expect.stringContaining('invalid arguments'),
  })
  expect(saveMistake).not.toHaveBeenCalled()
})

it('drops Hacker News items that miss a title', async () => {
  fetchMock.mockResolvedValueOnce(jsonResponse([{ id: 1 }, { id: 2, title: 'ok', url: 'https://a' }]))
  expect((await getHackerNewsBriefing()).items).toHaveLength(1)
})
```

- [ ] **Step 2:** Run `npx vitest run src/tools` in `backend/`. Expected: FAIL (cast accepts the bad args).
- [ ] **Step 3:** Add zod schemas next to each tool; replace both `as` casts; feed parsers use `z.array(itemSchema).parse` with per-item `safeParse` so one bad item is dropped.
- [ ] **Step 4:** Run the tests. Expected: PASS. Then `rg -n ' as [A-Z]\w+' src/tools` prints nothing.
- [ ] **Step 5:** Commit `fix: validate tool arguments and feed data at the boundary`.

Size: M (~200 lines).

### Task C3: Parse Firestore documents, SSE events and required env

Closes K-cast-firestore (`services/firestore.ts:198,208,259,359`), K-cast-sse (`frontend/src/api.ts:146,159`), K-env (`app.ts:74`).

**Files:**
- Create: `backend/src/services/firestoreSchemas.ts` (zod schemas for conversation and message docs)
- Modify: `backend/src/services/firestore.ts`, `backend/src/app.ts`, `frontend/src/api.ts`
- Create: `frontend/src/streamEvent.ts` (zod schema for `StreamEvent`, built from `types.ts`)
- Test: `backend/src/services/firestore.test.ts`, `backend/src/app.test.ts`, `frontend/src/api.test.ts`

**Interfaces:**
- Produces: `parseMessage(id: string, data: DocumentData): FirestoreMessage | undefined`, `parseConversation(id: string, data: DocumentData): FirestoreConversation | undefined`, `parseStreamEvent(raw: string): StreamEvent | undefined`, `requireEnv(name: string): string`.

- [ ] **Step 1: Write the failing tests**

```ts
it('skips a malformed message and logs it, keeping the rest', async () => {
  await seedMessages(convId, [validMessage('a'), { role: 'user' }, validMessage('b')])
  expect((await getMessages(convId)).map((m) => m.id)).toEqual(['a', 'b'])
  expect(log.warn).toHaveBeenCalledWith('firestore.message.invalid', expect.objectContaining({ convId }))
})

it('ignores an SSE line that is not a known event', async () => {
  const events = await collect(sseBody(['data: {"type":"nope"}', 'data: {"type":"done"}']))
  expect(events).toEqual([{ type: 'done' }])
})

it('refuses to start without GEMINI_API_KEY', () => {
  expect(() => createApp({ env: {} })).toThrow('GEMINI_API_KEY is required')
})

it('fails the stream with a clear error when the response has no body', async () => {
  await expect(streamTurn(responseWithoutBody())).rejects.toThrow('empty response body')
})
```

- [ ] **Step 2:** Run backend and frontend tests. Expected: FAIL.
- [ ] **Step 3:** Implement the parsers; replace the four casts, `res.body!` and `GEMINI_API_KEY!`. Malformed message: skip and warn (D5).
- [ ] **Step 4:** Run tests, typecheck, lint. Expected: PASS.
- [ ] **Step 5:** Commit `fix: parse Firestore docs, stream events and env at the boundary`.

Size: M (~300 lines).

### Task C4: Typed catalog loading and test builders instead of `as unknown`

Closes K-as-unknown (prod: `a2ui/corgiValidator.ts:66`, `a2ui/corgiComponents.ts:26`, `genui/a2ui/views/Corgi.tsx:32`, `eval/contentKinds.ts:205`, `formats/a2uiAgent.ts:142`, `formats/openuiProgram.ts:233`, `genui/openui/library.ts:82`; tests: 13 sites listed in the audit). Excluded: `a2ui/nullableEnums.ts:32` (reported as an upstream A2UI type exception).

**Files:**
- Create: `backend/src/ui/shared/agentCatalog.ts` (zod-validated JSON import; the frontend imports it through `@shared-ui`, so one loader serves both)
- Test builders stay in the test files that use them (`tableItem`, `rentChart`, `conversationDoc`); `ChatPage` takes the existing `Account` type, so its tests need no `User` fake. The casts left on main are on `User`, `ConversationDoc`, `UiItem` and `TableProps`, not the `Firestore`, `Response` and `GenerateContentResponse` fakes first listed here
- Modify: the 7 prod and 13 test sites

- [ ] **Step 1:** Write `loadCatalog` tests: a catalog JSON missing `components` throws `invalid catalog`; the shipped catalog parses.
- [ ] **Step 2:** Run. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement loaders; switch prod sites. Replace test casts with builders.
- [ ] **Step 4:** Verify: `rg -n 'as unknown' backend/src frontend/src` prints only `nullableEnums.ts:32` and the 2 `video` test items left for C4b (D11). All tests pass.
- [ ] **Step 5:** Commit `refactor: load catalogs through schemas and use typed test builders`.

Size: M (~250 lines).

### Task C5: Metrics sink and a structured logger

Closes K-console-override (`eval/runChatEval.ts:100-114`, `evalTurn.test.ts:36-38`, `runChatEval.test.ts:57`), K-console (13 raw `console.*` in server and browser code; eval CLIs keep stdout).

**Files:**
- Create: `backend/src/core/metrics.ts`, `backend/src/log.ts`
- Modify: `backend/src/core/AgentLoop.ts:134-135` (emit to sink), `backend/src/eval/runChatEval.ts`, `backend/src/eval/evalTurn.test.ts`, `backend/src/eval/runChatEval.test.ts`, `backend/src/routes/conversations.ts`, `backend/src/services/firestore.ts`, `backend/src/tools/registry.ts`, `backend/src/core/blockRenderer.ts`, `backend/src/core/ModelTitleGenerator.ts`, `backend/src/middleware/clientBuild.ts`, `backend/src/index.ts`, `frontend/src/hooks/useChatStream.ts:259`, `frontend/src/update/swClient.ts`

**Interfaces:**
- Produces: `type MetricsSink = (m: TurnMetrics) => void`; `AgentLoop` constructor option `metrics?: MetricsSink` (default logs via `log.info('turn.metrics', m)`); `log.info|warn|error(event: string, fields?: Record<string, unknown>)` writing one JSON line (Cloud Run structured logging).

- [ ] **Step 1:** Test: `new AgentLoop({ ..., metrics: sink })` run on a stub turn calls `sink` once with `{ steps: 1, ... }`; `runChatEval` collects metrics without touching `console.info` (`vi.spyOn(console, 'info')` not called).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; remove the override and its restore.
- [ ] **Step 4:** Verify: `rg -n 'console\.' backend/src frontend/src -g '!*.test.*' -g '!**/eval/**' -g '!**/scripts/**'` prints only `backend/src/log.ts` and `frontend/src/log.ts` (D15).
- [ ] **Step 5:** Commit `refactor: pass turn metrics through a sink and log as JSON`.

Size: M (~200 lines).

### Task C6: Wait for a pending reply with a Firestore listener

Closes K-polling (`routes/userTurn.ts:29-39`, 250 ms poll for up to 10 s).

**Files:**
- Modify: `backend/src/services/firestore.ts` (add `watchLastMessage`, next to `watchTurnCancel` at `:306`), `backend/src/routes/userTurn.ts`
- Create test: `backend/src/routes/userTurn.test.ts`

**Interfaces:**
- Produces: `watchLastMessage(convId: string, onChange: (m: FirestoreMessage | undefined) => void): () => void`; `settledHistory(convId, { timeoutMs })` resolves on the first snapshot where the last message no longer awaits a reply, or at timeout. `PendingReplyWait.pollMs` is removed.

- [ ] **Step 1:** Test with fake timers and an in-memory watcher: resolves as soon as the reply snapshot arrives (no 250 ms step); resolves with the pending history after `timeoutMs`; unsubscribes in both cases.
- [ ] **Step 2–4:** Fail, implement, pass (unit plus the existing `conversations.test.ts` cases for pending replies against the emulator).
- [ ] **Step 5:** Commit `refactor: wait for a pending reply with a listener instead of polling`.

Size: S (~120 lines).

### Task C7: Replace sleeps in tests

Closes K-sleeps (`conversations.test.ts:1087,1132,1135`, `evalTurn.test.ts:156,172`, `StubModelAdapter.test.ts:172`; e2e `stop.spec.ts:29`, `thinking.spec.ts:20`, `sw/site.ts:38`, `update.spec.ts:154`, `legacy-takeover.spec.ts:54`).

**Files:** the 11 sites above.

- [ ] **Step 1:** For each site, find what the sleep waits for. Replace with `vi.waitFor`/fake timers (unit) or a Playwright web-first assertion (`expect(locator).toBeVisible()`, `page.waitForResponse`) (e2e). If a sleep hides a real race, fix it in the product code and add a test for the race.
- [ ] **Step 2:** Verify: `rg -n 'setTimeout\(r|waitForTimeout|sleep\(' backend/src frontend/src e2e -g '*test*' -g '*spec*'` prints only `legacy-takeover.spec.ts:54` (D14); e2e passes 3 runs in a row (`npx playwright test --repeat-each=3`).
- [ ] **Step 3:** Commit `test: wait on conditions instead of fixed sleeps`.

Size: S–M (~150 lines).

### Task C8: Remove duplication

Closes K-dup (jscpd 14 clones).

**Files and target:**

| Clone | Into |
|---|---|
| `hnCache.ts` ≈ `anthropicNewsCache.ts` | `backend/src/services/feedCache.ts`: `createFeedCache<T>(name: string, ttlMs: number)` |
| Focus trap `ConfirmDialog.tsx:28-35` ≈ `HistoryDrawer.tsx:19-26` | `frontend/src/hooks/useFocusTrap.ts` |
| `genui/openuiActions.ts:12,89` ≈ `genui/a2ui/views/actions.ts:9,23` | `frontend/src/components/genui/uiAction.ts` |
| `frontend/src/types.ts:26-47` ≈ `backend/src/core/parts.ts:20-41` | Frontend imports the generated part schema from `backend/src/ui/shared` (same path the catalogs use) |
| `conversations.ts:374-384` ≈ `428-438`, `497-506` ≈ `515-524` | Local helpers in `conversations.ts` |
| `openui.ts:289-305` ≈ `openuiLibrary.ts:125-148`, `a2uiAgent.ts:116-127` ≈ `openuiLibrary.ts:67-78` | `decodeFailure` in `ui/formats/types.ts`; `blockingParseErrors`, `parseProblems`, `unknownComponentFailure` in `ui/formats/openuiProgram.ts` (the clones are decode-failure code, not prompt sections) |
| `parts.ts:308-316` ≈ `:332-340` ≈ `:255-263` (D13) | A local helper in `parts.ts` |
| `genui/a2ui/views/Layout.tsx:44-58` ≈ `:32-44` (D13) | A local helper in `Layout.tsx` |

- [ ] **Step 1:** Move each clone behind its existing tests first (no new behaviour, existing tests are the safety net); add one unit test per new module through its public API.
- [ ] **Step 2:** Verify: `npx jscpd backend/src frontend/src --min-lines 8 --format typescript,tsx,javascript --ignore "**/*.test.*,**/fixtures/**,**/*.json"` reports 0 clones (D13); all tests pass. Rows that touch UI (focus trap, `Layout.tsx`) get as-is/to-be screenshots.
- [ ] **Step 3:** One commit per row.

Size: M (net negative, ~−150 lines).

### Task C9: e2e env parity and stub fix

Closes K-e2e-env, K-stub-radio.

**Files:**
- Modify: `backend/.env.e2e` (add `GENUI_OPENUI_LIBRARY=chat`, `GENUI_A2UI_CATALOG=basic`; `GENUI_OUTPUT_MODES=openui,a2ui` was already set), `frontend/.env.e2e` (matching `VITE_` vars), `backend/src/providers/StubModelAdapter.ts:~77-78` (`RadioItem(label, value, description)`)
- Create: `backend/src/providers/stubTextModeTables.ts`, table replies chosen by system-prompt mark (D18)
- Test: `backend/src/providers/StubModelAdapter.test.ts`, `e2e/tests/output-modes.spec.ts` (no `genui.spec.ts` exists)

- [ ] **Step 1:** Test: the `/openui-form` stub output parses against the `chat` library schema with no errors; e2e: the OpenUI form shows each option's description under its label.
- [ ] **Step 2–4:** Fail, fix, pass.
- [ ] **Step 5:** Commit `test: run e2e with production GenUI flags`.

Size: S (~30 lines).

### Task C10: README and deploy docs match the code

Closes D-readme (`README.md:11,31,53-57`, env table, structure), D-deploy-task15, D-deploy-compat (`docs/deploy-compat.md:47`).

**Files:**
- Modify: `README.md`, `docs/deploy-compat.md:47`
- Delete: `docs/deploy-task15.md`

- [ ] **Step 1:** Rewrite README facts from the code: SDK `@google/genai`, models from `backend/src/providers/gemini/config.ts`, port 8080, deploy = push to main (link the workflows), env table generated from `backend/.env.example`, `frontend/.env.example` and both workflows (`PORT`, `AGENT_*`, `GENUI_*`, `VITE_*`), structure includes `e2e/`, `docs/`, `scripts/`, plus an "e2e" section (Java 25, emulator command).
- [ ] **Step 2:** Verify each README claim with a command and list them in the PR body (e.g. `rg -n 'PORT' backend/src/index.ts`).
- [ ] **Step 3:** Commit `docs: make README match the code and drop the one-off deploy plan`.

Size: S (~150 doc lines).

### Task C11: Delete stale docs and orphan images

Closes D-stale-html, D-done-plans, D-orphans.

**Files:**
- Delete: `docs/backend.html`, `docs/frontend.html`, `docs/agentic-loop-explainer.html`, `docs/thought-signature-explainer.html` (D7)
- Delete: the 4 implemented plans in `docs/superpowers/plans/` and spec `2026-12-12` (D7)
- Delete: every image under `docs/` no Markdown or HTML file references (D17): 102 in the 11 folders of `docs/superpowers/plans/images/` on main, and the 20 `docs/superpowers/screenshots/mode-expressiveness/` images that only the deleted plan used, 122 in all (9.4 MB)
- Delete: `docs/superpowers/specs/2026-12-13-generative-ui-design.html` and `2026-12-13-generative-ui-vendor-neutral-review.md`, which only describe and review the deleted spec `2026-12-12` (D17)
- Create: `.github/scripts/docs-images.mjs` and `docs-images.test.mjs`; the existing "Test Node scripts" CI step fails on an image under `docs/` no Markdown or HTML file references (D17)

- [ ] **Step 1:** Run the new check; expected: fails, listing the unreferenced images.
- [ ] **Step 2:** Delete; rerun; expected: no output, exit 0.
- [ ] **Step 3:** Commit `docs: remove stale explainers, finished plans and orphan images`.

Size: S (deletions, ~30 lines of script).

### Task C4b: Parse eval records where they are read (D11)

**Files:** create `backend/src/eval/evalRecord.ts` (zod schema); modify `backend/src/eval/evalIo.ts:26`, `summarize.ts`, `contentKinds.ts` and their tests.

- [ ] **Step 1:** Test: `readRecords` on a directory holding a record whose ui item has component `video` returns it, and `summarize` reports `unclassified: ['video']`; a file that is not a record throws with its file name.
- [ ] **Step 2–4:** Fail, implement, pass. Verify `rg -n 'as unknown' backend/src frontend/src` prints only `nullableEnums.ts:32`.
- [ ] **Step 5:** Commit `refactor: parse eval records where they are read`.

### Task C12: Typecheck backend tests (D12)

**Files:** `backend/package.json` (`typecheck` script over a config that includes tests), `.github/workflows/ci.yml` (backend job step), the test files with errors.

- [ ] **Step 1:** Add the CI step and script; run; expected: fails with the current errors.
- [ ] **Step 2:** Fix each error in the tests (no casts, no suppressions); rerun; expected: exit 0.
- [ ] **Step 3:** Commit `test: typecheck backend tests in CI`.

### Task C13: A2UI broken and cut-off blocks show the text version they promise (added 2026-12-30, found during C9, approved)

In production, an A2UI block that does not compile showed "Couldn't show this as UI, so here is a text version." with no text after it. `a2uiAgent.ts` gave a failed compile no text version.

**Files:** `backend/src/ui/formats/a2uiAgent.ts`, `backend/src/core/blockRenderer.ts`, `backend/src/providers/stubTextModeTables.ts`, `backend/src/providers/StubModelAdapter.ts`; tests `ui/formats/a2uiAgent.textVersion.test.ts`, `core/blockRenderer.textVersion.test.ts`, `AgentLoop.invalidBlocks.test.ts`, `blockRenderer.test.ts`, `StubModelAdapter.test.ts`, `e2e/tests/output-modes.spec.ts`.

- [ ] **Step 1:** Failing tests: a cut-off or broken multi-statement block keeps the text of its complete statements; a notice without a text version does not promise one; e2e, both modes show the text version after the notice.
- [ ] **Step 2:** The text version of a failed compile comes from the SDK's non-final compile (`isFinal = false`), which keeps complete statements. With no text, the notice is "Couldn't show this as UI." The stub's A2UI broken and cut-off replies get an intro statement, as model replies have.
- [ ] **Step 3:** Commit `fix: show the text version a failed A2UI block promises`.

### Task C14: OpenUI library tables format and align numbers like tools and A2UI (added 2026-12-30, found during C9, approved)

The library `Table` shows `152000` and `4.5`, aligned to the start, where tools and A2UI show `152,000` and `4.5%`, aligned right. Thousands separators, percent, and end-aligned numeric columns, with before/after screenshots.

**Decision (t16, 2026-12-30): A.** The library's `Col(label, data, type?)` has no format, so the frontend cannot tell a percent column from a number column.

| Option | Result | Why not |
|---|---|---|
| **A (chosen)** | Corgi view for the library `Table`. Number columns get thousands separators and end alignment, and percent stays as the model wrote it (`4.5`) | — |
| B | Add `format` to corgi's `Col`: full parity, including `4.5%` | Changes the model prompt and shifts the eval baseline |
| C | Infer percent from a `%` in the column label | Wrong whenever the label doesn't say |

**Files:** `frontend/src/components/genui/openui/TableView.tsx` (new; reuses `formatCell` and `columnAlign` from `@shared-ui/catalog` and the library's table parts), `library.ts` (overrides `Table`), test `tableView.test.tsx`, `e2e/tests/output-modes.spec.ts` (OpenUI: `152,000`, `4.5`, right).

- [ ] **Step 1:** Failing tests: separators in number columns, `4.5` unchanged, number columns and their headers end-aligned, text columns start-aligned, paging by 10 kept; e2e OpenUI rent cell is `152,000`, right-aligned.
- [ ] **Step 2:** Override `Table` with `TableView`; the pager uses corgi's FontAwesome chevrons.
- [ ] **Step 3:** Commit `fix: format and align numbers in OpenUI library tables like tools and A2UI`.

---

## Optional PRs (visible change; approve each on its own)

### Task O1: Failed chat load shows an inline error with Try again

Closes U-load-fail (`ChatPage.tsx:193-198` shows "Start a conversation" plus a toast).

**Files:**
- Modify: `frontend/src/pages/ChatPage.tsx`, `frontend/src/components/MessageList.tsx` (or the empty-state block)
- Create: `frontend/src/components/LoadFailedState.tsx`
- Test: `frontend/src/pages/ChatPage.test.tsx`

**Interfaces:**
- Produces: `loadFailedFor: string | null` state in `ChatPage`; `<LoadFailedState onRetry={() => void} />` renders `role="alert"` "Couldn't load this chat." and a secondary `Button` "Try again".

- [ ] **Step 1: Write the failing tests**

```tsx
it('shows an inline error with Try again when messages fail to load', async () => {
  api.getMessages.mockRejectedValueOnce(new Error('500'))
  renderChat({ route: '/c/abc' })
  expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load this chat.")
  expect(screen.queryByText('Start a conversation')).not.toBeInTheDocument()
})

it('reloads once and keeps one copy of local messages on Try again', async () => {
  api.getMessages.mockRejectedValueOnce(new Error('500')).mockResolvedValueOnce([stored('m1')])
  renderChat({ route: '/c/abc', pending: [local('p1')] })
  await userEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  expect(api.getMessages).toHaveBeenCalledTimes(2)
  expect(screen.getAllByTestId('message')).toHaveLength(2)
})
```

- [ ] **Step 2–4:** Fail, implement (no toast for this case), pass.
- [ ] **Step 5:** Acceptance: as-is/to-be screenshots desktop and phone; e2e `load-failure.spec.ts` routes `**/api/conversations/*/messages?*` to 500 and checks the alert.
- [ ] **Step 6:** Commit `fix: show a failed chat load inline with Try again`.

Size: S (~120 lines).

### Task O2: Delete reachable on touch; one noun "chat"

Closes U-hover-delete (`ConversationRow.tsx:37`), U-copy-noun (`ConversationRow.tsx:36` "Delete conversation", `ChatPage.tsx:234`, `ConversationList.tsx:84-86` confirm "Delete").

**Files:**
- Modify: `frontend/src/components/ConversationRow.tsx`, `frontend/src/components/ConversationList.tsx`, `frontend/src/pages/ChatPage.tsx:234`
- Create test: `frontend/src/components/ConversationRow.test.tsx`

- [ ] **Step 1:** Tests: the delete button has no `opacity-0` class below `lg` (class contains `lg:opacity-0`); its name is "Delete chat"; the dialog's confirm button is "Delete chat"; tapping the row title still calls `onSelect`; the button box is at least 44×44 (`size-11`).
- [ ] **Step 2–4:** Fail, implement (`opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100`), pass.
- [ ] **Step 5:** Commit `fix: show delete on touch and call it a chat everywhere`.

Size: S (~40 lines).

### Task O3: "Stopped" marker on a stopped reply

Closes U-stopped (`useChatStream.ts:166` sets `status: 'interrupted'`, nothing renders it).

**Files:**
- Modify: `frontend/src/components/MessageList.tsx` (assistant footer, before Copy)
- Test: `frontend/src/components/MessageList.test.tsx`

- [ ] **Step 1:** Tests: an assistant message with `status: 'interrupted'` renders the text "Stopped" before Copy; a stored message loaded with that status renders it too; a completed message does not.
- [ ] **Step 2–4:** Fail, implement (text only, `text-xs text-gray-500`, no action; D3), pass.
- [ ] **Step 5:** Commit `feat: mark a stopped reply`.

Size: S (~30 lines).

### Task O4: Separate text from different agent steps

Closes U-text-join (`core/parts.ts:263-273`: `openText` stays open across steps, giving "rents changed.I can only…").

**Files:**
- Modify: `backend/src/core/parts.ts` (new public `PartAssembler.endStep(): PartEvent[]`), `backend/src/routes/conversations.ts` (call it on each step boundary), `backend/src/core/AgentLoop.ts` (emit a `step_end` stream item if none exists)
- Test: `backend/src/core/parts.test.ts`, `backend/src/core/AgentLoop.render.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
it('separates text from two steps with a blank line', () => {
  const parts = new PartAssembler()
  parts.text('Here is how rents changed.')
  parts.endStep()
  parts.text('I can only chart numbers from a search.')
  expect(parts.content).toBe('Here is how rents changed.\n\nI can only chart numbers from a search.')
  expect(parts.parts.filter((p) => p.type === 'text')).toHaveLength(1)
})

it('adds no separator when a step produced no text', () => {
  const parts = new PartAssembler()
  parts.endStep()
  parts.text('Only step.')
  expect(parts.content).toBe('Only step.')
})
```

- [ ] **Step 2–4:** Fail, implement: `endStep()` marks the open text part so the next `text()` delta in that part is prefixed with `"\n\n"` (D8), pass. Run `AgentLoop.render.test.ts` and e2e `/chart` to confirm the stored text matches what streams.
- [ ] **Step 5:** Commit `fix: keep text from separate agent steps apart`.

Size: S (~50 lines).

### Task O5: Accessible toast and a sign-in error

Closes U-toast (`ChatPage.tsx:314`: no role, `whitespace-nowrap`, 4 s), U-login-error (`LoginPage.tsx:6-17`: no catch).

**Files:**
- Create: `frontend/src/components/Toast.tsx`
- Modify: `frontend/src/pages/ChatPage.tsx:314`, `frontend/src/hooks/useToast.ts` (6000 ms), `frontend/src/pages/LoginPage.tsx`
- Test: `frontend/src/hooks/useToast.test.ts`, `frontend/src/pages/LoginPage.test.tsx`, new `frontend/src/components/Toast.test.tsx`

- [ ] **Step 1:** Tests: toast has `role="status"` and wraps (no `whitespace-nowrap`, `max-w-[min(90vw,480px)]`); toast stays 6000 ms; toast copy for delete failure is "Couldn't delete this chat. Try again."; when `signInWithPopup` rejects with anything other than `auth/popup-closed-by-user`, LoginPage shows `role="alert"` "Sign-in didn't finish. Try again." and the button stays enabled.
- [ ] **Step 2–4:** Fail, implement, pass.
- [ ] **Step 5:** Commit `fix: announce toasts and show sign-in errors`.

Size: S (~100 lines).

### Task O6: Layout fixes: table wrap, chart ticks, row alignment, skeleton

Closes U-table-wrap (`tableCells.css:6` `overflow-wrap: anywhere`), U-chart-ticks (lowest y label "80K" collides with first x label "2022"), U-indent (`ReasoningRow.tsx:7` `px-1`, `AssistantParts.tsx:25` `px-1`, `:47` `border-l-2`), U-skeleton (`HistoryListState.tsx:24-31`).

**Files:**
- Modify: `frontend/src/components/ui/tableCells.css`, `frontend/src/components/ui/ChartCard.tsx:150-176` and `LineChart.tsx`, `frontend/src/components/ReasoningRow.tsx`, `frontend/src/components/AssistantParts.tsx:25`, `frontend/src/components/HistoryListState.tsx`
- Test: `frontend/src/components/ui/TableCard.test.tsx`, `ChartCard.yaxis.test.tsx`, `AssistantParts.test.tsx`, new `HistoryListState.test.tsx`

- [ ] **Step 1:** Tests: table cells use `overflow-wrap: break-word` (numbers never split mid-digit); in `ChartCard.yaxis.test.tsx` the bottom y tick label's box and the first x tick label's box do not intersect at width 360 and 760; reasoning and activity rows have no horizontal padding (left edge equals text column); skeleton renders 3 rows, one line each, same height as a `ConversationRow`, no `border-b`.
- [ ] **Step 2–4:** Fail, implement, pass. Remove the reasoning `border-l-2` (unslop-ui rule 1).
- [ ] **Step 5:** Commit per fix (four commits).

Size: M (~150 lines).

### Task O7: One button component, visible focus, placeholder contrast, accent token

Closes U-buttons (hand-rolled buttons: `ConfirmDialog.tsx:66,74`, `MessageNotice.tsx:18`, `OutputModePicker.tsx:43,62`, `ReasoningRow.tsx:38`, `SidebarFooter.tsx:15`, `SidebarPanel.tsx:26`, `ConversationRow.tsx:28`), U-focus, U-placeholder (`MessageInput.tsx:67`, 4.00:1), U-disabled-send (2.03:1), U-accent-dup (`openui/theme.css:18,19,21,29`, `ui/chartStyle.ts:34`, `ui/DiagramCard.tsx:17`).

**Files:**
- Modify: `frontend/src/components/Button.tsx` (add `danger` and `ghost` variants, one `focus-visible:outline-2 outline-offset-2 outline-accent` rule), the 9 sites above, `frontend/src/components/MessageInput.tsx` (`placeholder:text-gray-500`), `frontend/src/index.css` (`--color-accent-disabled`), the 3 accent duplicates (read `var(--color-accent)` / one exported constant)
- Test: `frontend/src/components/Button.test.tsx`, a11y test using `axe` on ChatPage and LoginPage

- [ ] **Step 1:** Tests: each variant renders the focus classes; `rg -n '<button' frontend/src/components -g '!Button.tsx' -g '!*.test.*'` matches only the documented exceptions (OpenUI/A2UI views that render model-defined buttons); axe reports no `color-contrast` violations on the empty chat and the login page.
- [ ] **Step 2–4:** Fail, implement, pass.
- [ ] **Step 5:** Commit `refactor: one Button with visible focus; fix contrast; single accent token`.

Size: M (~200 lines).

### Task O8: Output mode picker and badge only for developers

Closes U-dev-ui (`OutputModePicker` in every header; `ModeBadge.tsx` under every non-tools reply; labels "OpenUI Lang", "A2UI 1.0 messages").

**Files:**
- Create: `frontend/src/devMode.ts` (`isDevMode(): boolean`, reads `localStorage['corgi.dev'] === '1'`)
- Modify: `frontend/src/components/ChatHeader.tsx`, `frontend/src/components/ModeBadge.tsx` (or its caller), `frontend/src/outputMode.ts` (mode falls back to the default when dev mode is off)
- Test: `frontend/src/devMode.test.ts`, `frontend/src/components/OutputModePicker.test.tsx`, new `ModeBadge.test.tsx`

- [ ] **Step 1:** Tests: without the flag, no picker in the header, no badge under replies, and sends use the default mode even if a non-default mode is stored; with the flag, both show as today.
- [ ] **Step 2–4:** Fail, implement, pass.
- [ ] **Step 5:** Commit `feat: hide output mode controls unless dev mode is on`.

Size: S (~80 lines).

### Task O9: Plain copy for notices, activity labels and briefing headings

Closes U-notice-copy (`backend/src/core/notices.ts`), U-activity (`tools/registry.ts:145` "Building UI"/"Built UI"), U-emoji (`prompts/hackernews.ts:22-39`, `prompts/anthropicNews.ts:9`).

**Files:**
- Modify: `backend/src/core/notices.ts`, `backend/src/tools/registry.ts:145` (`ui_block: null`, no row; failure still shows via notice), `backend/src/prompts/hackernews.ts`, `backend/src/prompts/anthropicNews.ts`, `frontend/src/components/AssistantParts.tsx:53` (drop `italic`)
- Test: `backend/src/core/notices.test.ts`, `backend/src/tools/registry.test.ts`, prompt snapshot tests

| Now | Proposed |
|---|---|
| Response truncated — output token limit reached. | This reply hit the length limit, so it ends early. |
| Response stopped — the model was repeating itself. | This reply stopped because it started repeating itself. |
| `Stopped after ${steps} tool steps.` | `This reply stopped after ${steps} steps.` |
| `Stopped after ${s} s.` | `This reply stopped after ${s} seconds.` |
| Building UI / Built UI | (no row) |
| Emoji section headings in briefings | Plain headings |

- [ ] **Step 1:** Tests assert the new strings exactly; `toolActivity('ui_block')` is `undefined`; the briefing prompt contains no character in `\p{Extended_Pictographic}`.
- [ ] **Step 2–4:** Fail, implement, pass. Old stored notices keep their stored text (no migration).
- [ ] **Step 5:** Commit `fix: plain copy for notices and activity rows`.

Size: S (~60 lines).

### Task O10: No nested card in A2UI; wordmark does not reload

Closes U-nested-card (A2UI `Card` inside the reply card, `genui/a2ui/views/Layout.tsx`), U-wordmark (`SidebarPanel.tsx:26` `window.location.reload()`).

**Files:**
- Modify: `frontend/src/components/genui/a2ui/views/Layout.tsx`, `frontend/src/components/SidebarPanel.tsx`
- Test: new `Layout.test.tsx`, new `SidebarPanel.test.tsx`

- [ ] **Step 1:** Tests: an A2UI `Card` rendered as the root child of the reply surface has no background or padding of its own (a nested `Card` keeps them); the wordmark is a link to `/` that starts a new chat via the router (no `window.location.reload` call).
- [ ] **Step 2–4:** Fail, implement, pass.
- [ ] **Step 5:** Commit `fix: flatten the top-level A2UI card; wordmark opens a new chat`.

Size: S (~60 lines).

---

## Order and dependencies

- C1 first (Node security fix and format check guard every later PR).
- C3 before C5 (logger is used by the skip-and-warn path; if C5 lands first, C3 uses it directly).
- C4 before C8 row 4 (shared part schema uses the catalog loading pattern).
- C4b right after C4; C12 last (it touches many test files).
- C9 before O-tasks that add e2e checks (O1, O3, O4, O10).
- O7 before O1 and O5 if both are approved (they use the new `Button` variants); otherwise O1/O5 use the existing `secondary` variant.
- Everything else is independent.

## Risks

| Risk | Mitigation |
|---|---|
| C3 rejects real stored data written by older builds | Skip-and-warn, never throw; run the parser over an emulator export of a production-shaped fixture set before merge |
| C2 makes the model fail tools it used to "get away with" | Error text names the field so the model can retry; watch `turn.metrics` tool error rate for a day after deploy |
| C6 listener leaks if a request aborts | Unsubscribe on resolve, timeout and request `close`; test all three |
| O4 changes stored text for new replies | Only new replies; history text join (`historyText`) updated in the same PR |
| O8 hides the picker from the owner | `localStorage.setItem('corgi.dev','1')` in the README |

## Out of scope

- Sequence diagram uses ~300 of 760 px: needs a layout algorithm change in `sequenceLayout.ts` (separate plan).
- Splitting large files and functions (`ui/shared/catalog.ts` 829 lines, `StubModelAdapter.ts` 739, `ChatPage` 258-line function, `useChatStream` 253, full list in the audit's `fnlen.txt`): many conflicts with the PRs above; separate plan after these land.
- Dark mode (the app has none).
- Real Gemini replies, the Google popup error path, update bar, offline and flashcards screens were not checked in the audit, so no fixes are planned for them.
