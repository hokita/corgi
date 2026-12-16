# Thinking Bubble with Reasoning Inside — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the grey Thinking bubble on screen from send until the answer starts, and show the streamed reasoning inside it instead of switching to the small "Thinking… <heading>" row.

**Architecture:** `awaitsContent` stops treating streamed reasoning as content: any reasoning at the end of the reply means the model is still thinking. While the bubble shows, `MessageList` splits those trailing reasoning parts off (`splitTrailingReasoning`) and passes their summary to `ThinkingProgress`, which renders "Thinking…" (the only `role=status` text), the latest reasoning title and a three-line tail of the reasoning text. Everything else goes to `AssistantParts` exactly as before, so "Thought for Ns" rows, activity rows, sources and the bubble split are unchanged once the answer starts and after a reload.

**Tech Stack:** React 19 + Tailwind (frontend), Vitest + Testing Library, Playwright e2e against the stub model adapter (backend).

**Spec:** the approved request in this session (summarised below under Global Constraints); background in `docs/superpowers/specs/2026-12-12-generative-ui-design.md` (reasoning rows, #68) and `docs/superpowers/plans/2026-12-15-sw-update.md` (Thinking bubble, #75).

## As-is / to-be

Images are in `docs/superpowers/plans/images/2026-12-16-thinking-bubble/{asis,tobe}-{phone,desktop,phone-dark}-*.png` (phone 390 px and desktop 1280 px; before reasoning, while reasoning streams, after the answer starts, later step). The side-by-side HTML version is `/tmp/corgi-thinking-bubble/plan.html`.

| State | As-is | To-be |
|---|---|---|
| Before reasoning | grey bubble, spinner, "Thinking…" | same |
| Reasoning streams | bubble disappears; small grey row "⟳ Thinking… Reading the question" | bubble stays: "⟳ Thinking…" + bold title + last 3 lines of the reasoning text |
| Answer starts | "Thought for Ns ›" row, answer bubble | same |
| Later step (after an activity / text, before next text) | plain "Thinking…" bubble; the step's reasoning is folded into the first Thought row while streaming | bubble with that step's reasoning inside; first Thought row shows only earlier steps until the answer resumes |

## Global Constraints

- One grey Thinking bubble from send until the first visible answer part (text or UI component); no separate reasoning row while it shows.
- `role=status` (polite) wraps only the label ("Thinking…" or the server step); streamed reasoning text is outside any live region.
- No new animation; the existing FontAwesome spinner already honours `prefers-reduced-motion`.
- Stop, error and completion clear the bubble as today (`streaming=false`); the bubble still renders on the first render after send.
- Activity rows, sources/Search Suggestions placement and the grounding bubble split are unchanged; history-loaded chats render exactly as today.
- Phone widths: no page-level horizontal scroll at 375 px; the bubble never exceeds the message column (`max-w-full`).
- Light and dark: the app has no dark theme today (no `dark:` classes, no `prefers-color-scheme`), so the bubble uses the same light palette as every other bubble; verified with the OS in dark mode.
- No code comments; no lint/type suppressions.

## Review Focus

- Reasoning that finished (`durationMs` set) while a silent tool runs before any text: the bubble must stay, with the reasoning inside. → Task 2 test "keeps waiting after reasoning ends until the answer starts".
- Reasoning after answer text in a later step (text → reasoning): bubble below the text with that step's reasoning; the earlier Thought row must not double-count it. → Task 3 test "shows a later step's reasoning in the bubble below the earlier answer".
- A summary with no `**heading**`: no empty title element, tail still shown. → Task 3 `ThinkingProgress` test "shows the tail without a title when the summary has no heading".
- A very long single-word reasoning token on a phone: must wrap, not widen the page. → Task 4 e2e at 375 px asserts no horizontal scroll while the reasoning streams.
- Stop while reasoning streams: bubble gone, reasoning kept as a "Thought for 0s"-style row. → Task 4 e2e "stopping while it reasons clears the bubble and keeps the Thought row".

---

### Task 1: Stub `/muse` mode with slow, streamed reasoning across two steps

**Files:**
- Modify: `backend/src/providers/StubModelAdapter.ts`
- Test: `backend/src/providers/StubModelAdapter.test.ts`

**Interfaces:**
- Produces: user message `/muse` → step 0: `reasoning.delta "**Reading the question** I check what is being asked"`, 1500 ms, `reasoning.delta " and which sources would help."`, 1500 ms, `builtin_tool web_search start/end` (activity "Searched the web"), `text.delta "First, the facts."`, `tool_call save_english_mistake`, `step.end tool_calls`. Step 1: `reasoning.delta "**Wrapping up** I combine the facts into one answer."`, 1500 ms, `text.delta "Here is my answer after musing."`, `step.end complete`. Reasoning is emitted regardless of `req.reasoning` (the e2e backend runs with summaries on; the mode exists only for this UI).

- [ ] **Step 1:** Failing tests `describe('StubModelAdapter muse mode')`: with fake timers, after 1000 ms only the first reasoning delta is out; after the full run step 0 event types equal `['reasoning.delta','reasoning.delta','builtin_tool','builtin_tool','text.delta','tool_call','step.end']`; step 1 equals `['reasoning.delta','text.delta','step.end']` with the exact texts above.
- [ ] **Step 2:** `cd backend && npx vitest run src/providers/StubModelAdapter.test.ts` → FAIL (stub reply instead).
- [ ] **Step 3:** Add `MUSE_PREFIX = '/muse'`, `MUSE_DELAY_MS = 1500`, `private async *museReply(step: number): AsyncIterable<StepEvent>`; route before the generic reply.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `test(stub): add /muse mode with slow streamed reasoning`.

### Task 2: `awaitsContent` keeps waiting through reasoning; `splitTrailingReasoning`

**Files:**
- Modify: `frontend/src/parts.ts`
- Test: `frontend/src/parts.test.ts`

**Interfaces:**
- Produces: `awaitsContent(message: Message): boolean` — true when the shown parts (same `showsSomething` filter) end in one or more reasoning parts; otherwise the existing rule on the last shown non-reasoning part (none → true, activity → not running, ui → true, else false).
- Produces: `splitTrailingReasoning(parts: Part[]): { rest: Part[]; thinking: string }` — sorts by index, takes the reasoning parts after the last shown non-reasoning part, returns the other parts as `rest` and the non-empty trailing summaries joined with `'\n\n'` as `thinking`.
- Produces: `reasoningPreview(summary: string): { title?: string; tail: string }` — `title` = last `**…**` heading (trimmed); `tail` = text after that heading (or the whole summary without headings), with `**` removed and whitespace collapsed to single spaces, trimmed.

- [ ] **Step 1:** Failing tests: replace "does not wait while the first step thinks" with "waits while the first step thinks" (`[reasoning A]` → true); add "keeps waiting after reasoning ends until the answer starts" (`[reasoning A durationMs 1000]` → true; `+ text 'Hi'` → false); "stops waiting once text, reasoning or a notice shows" becomes "…text or a notice…" and asserts `[reasoning done, text]` false. `splitTrailingReasoning`: `[r0 'A' done, t1 'Here.', r2 'B']` → rest `[r0,t1]`, thinking `'B'`; `[r0 'A', r1 'B']` → rest `[]`, thinking `'A\n\nB'`; `[r0, t1 'Hi']` → rest unchanged, thinking `''`; empty-text part between keeps reasoning trailing. `reasoningPreview('**Plan** one\n\n**Check** two  three')` → `{ title: 'Check', tail: 'two three' }`; `'plain words'` → `{ tail: 'plain words' }`; `'**Only title**'` → `{ title: 'Only title', tail: '' }`.
- [ ] **Step 2:** `cd frontend && npx vitest run src/parts.test.ts` → FAIL.
- [ ] **Step 3:** Implement in `parts.ts`. `ReasoningRow` stays unchanged: its streaming branch now only shows for an open reasoning part outside a live stream.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `feat: keep waiting for the answer while the model reasons`.

### Task 3: Reasoning inside the Thinking bubble

**Files:**
- Modify: `frontend/src/components/ThinkingProgress.tsx`, `frontend/src/components/MessageList.tsx`
- Test: `frontend/src/components/ThinkingProgress.test.tsx`, `frontend/src/components/MessageList.test.tsx`

**Interfaces:**
- Consumes: `awaitsContent`, `splitTrailingReasoning`, `reasoningPreview` (Task 2).
- Produces: `ThinkingProgress({ step?: string | null; reasoning?: string })`. Outer `div data-testid="thinking-indicator"` is the grey bubble (`bg-gray-200 rounded-[18px_18px_18px_4px] text-sm max-w-full`); inside it a `div role="status" aria-live="polite" aria-busy="true"` with the spinner and `step ?? 'Thinking…'`; when `reasoning` is non-empty, a `div data-testid="thinking-reasoning"` (no live region) with `title` in `font-medium text-gray-700` (omitted when undefined) and the tail in `data-testid="thinking-tail"`: `text-xs text-gray-600 break-words`, clamped to the last three lines (`max-h-[4.5em] overflow-hidden flex flex-col justify-end` with a top fade mask).
- `MessageList`: when `thinking`, render `AssistantParts` with `rest` (skip it when `rest` is empty) and `ThinkingProgress reasoning={thinking}`; otherwise unchanged.

- [ ] **Step 1:** Failing tests. ThinkingProgress: status holds only the label (`status` text is exactly "Thinking…" even with reasoning); bubble (`thinking-indicator`) has the grey classes; reasoning title and tail render outside the status; "shows the tail without a title when the summary has no heading". MessageList: replace "hides once a thought-for row arrives" with "keeps the bubble with the reasoning inside while the first step thinks" (`[reasoning '**Reading** I check', no duration]` → status present, `thinking-reasoning` has "Reading" and "I check", no `reasoning-row`); "keeps the bubble after the reasoning ends until the answer starts" (`durationMs 3000`, no text → bubble, no row); "replaces the bubble with the Thought row once the answer starts" (`+ text` → no status, row "Thought for 3s"); "shows a later step's reasoning in the bubble below the earlier answer" (`[r0 '**Plan**' 4000, t1 'Here.', r2 '**Close** finishing']` → one row "Thought for 4s", bubble with "Close"; DOM order row, answer bubble, thinking bubble); "renders history exactly as before when not streaming" (same parts, `streaming=false` → no status, one row "Thought for 4s", answer bubble).
- [ ] **Step 2:** `cd frontend && npx vitest run src/components` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command → PASS; then `npm test`, `npm run lint`, `npm run typecheck`.
- [ ] **Step 5:** Commit `feat: show streamed reasoning inside the Thinking bubble`.

### Task 4: e2e coverage, docs, screenshots

**Files:**
- Modify: `e2e/tests/thinking.spec.ts`; docs `docs/frontend.html` and `docs/superpowers/specs/2026-12-12-generative-ui-design.md` (Thinking indicator / reasoning row sections); `README.md` stub-command list if it lists stub modes.
- Create: `docs/superpowers/plans/images/2026-12-16-thinking-bubble/{asis,tobe}-{phone,desktop,phone-dark}-*.png`

- [ ] **Step 1:** e2e tests with `/muse`: "shows the bubble before any reasoning" (status "Thinking…" visible, no `reasoning-row`); "shows the reasoning inside the bubble while it streams" (`thinking-reasoning` contains "Reading the question", `reasoning-row` count 0, still visible after the second delta); "replaces the bubble with the Thought row once the answer starts" (after "First, the facts." the status is gone or below it, `reasoning-row` matches `/^Thought for \d+s/`); "shows the next step's reasoning in the bubble after the activity" ("Searched the web" row, bubble with "Wrapping up", exactly one `reasoning-row`, then final text, no status, one row); "stopping while it reasons clears the bubble and keeps the Thought row"; "has no page-level horizontal scroll at 375 px while reasoning streams". Existing `/ponder` tests stay.
- [ ] **Step 2:** Run e2e on origin/main frontend behaviour is not possible in-branch; run against the branch: `cd e2e && npx playwright test` → all green (dev + sw projects).
- [ ] **Step 3:** Update docs; capture as-is (origin/main frontend + `/muse` stub) and to-be screenshots at 390×844 and 1280×800.
- [ ] **Step 4:** Backend + frontend lint, tsc, unit tests; e2e green.
- [ ] **Step 5:** Commit `test(e2e): cover reasoning inside the Thinking bubble` and `docs: describe the Thinking bubble with reasoning`.
