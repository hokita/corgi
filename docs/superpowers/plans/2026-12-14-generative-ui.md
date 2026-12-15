# corgi Generative UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Assistant turns become an ordered list of typed parts (reasoning, activity, sources, text, tables, charts, notices) produced by a provider-neutral agent loop, rolled out in seven reversible steps (0, 0.5, 1–6).

**Architecture:** A neutral core (`AgentLoop`) drives any `ModelAdapter` through `streamStep(StepRequest) → AsyncIterable<StepEvent>` and maps step events to parts; Gemini specifics (SDK, thought signatures, grounding, finishReason) live only in `GeminiAdapter`. The SSE protocol v2 and Firestore `parts` carry no provider names. Each step is one PR, behind its own flag, with rollback = flag off or redeploy the previous revision; no data migration.

**Tech Stack:** Node 26 + Express + TypeScript + Vitest (backend), React 18 + Vite + Tailwind + Vitest/RTL (frontend), Playwright (e2e), `@google/genai` 3.9.x, Langfuse (OTel), Firestore (Admin SDK).

**Spec:** `docs/superpowers/specs/2026-12-12-generative-ui-design.md` (+ review `2026-12-13-generative-ui-vendor-neutral-review.md`). Decisions for open questions 1–17: `/tmp/corgi-genui/DECISIONS.md` (copied below in "Decisions in force").

## Global Constraints

- Red/green TDD for every task: failing test first, minimal code, refactor green.
- No code comments; no `eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `as unknown as`, or rules turned off.
- Only `backend/src/providers/gemini/**` imports `@google/genai` (from step 0.5; in step 0 only the two Gemini provider files).
- No field, event, part type, flag or UI string names a provider, except inside the Gemini adapter and the Q5 `attribution` (required by Google's grounding terms).
- Part types: `reasoning | activity | sources | text | ui | notice`; events `message.start`, `part.start`, `part.delta`, `part.end`, `suggestions`, `message.end {status, reason?}`; `reason ∈ max_tokens | step_limit | deadline | cancelled | content_filter | error`.
- `activity.tool` value for search is `"web_search"`; `sources.queries?` optional; no `searchEntryPointHtml`.
- Never stored or sent to the client: raw chain-of-thought, `ProviderState` (thought signatures, raw provider parts), raw tool args/results.
- Limits: `AGENT_MAX_STEPS` default 5, turn deadline 90 s, ≤ 4 `ui` parts/message, reasoning summary ≤ 8 000 chars, ≤ 20 sources, message doc ≤ 256 KB, `ui.props` ≤ 64 KB.
- Catalog schemas use the portable JSON Schema subset: fixed keys, nullable optionals, `enum`, column-aligned arrays.
- Each step: all backend + frontend unit tests, lint, typecheck, build, format check and e2e green before the PR.
- No new production env var or secret without stopping to ask; flags default to today's behaviour so an unset variable is safe.
- Firestore writes stay at 2 per turn (user message, final assistant message).

## Decisions in force (from DECISIONS.md)

Q1 A · Q2 show collapsed "Thought for Ns" with expandable summary, stored capped at 8 000 chars · Q3 hide `save_english_mistake`, show web search / HN / Anthropic-news activity rows every time · Q4 charts only from tool/search data in the same turn or user-written numbers, never model memory · Q5 source chips + Google Search Suggestions widget rendered inline in a Shadow DOM, scripts and handlers stripped (user follow-up 2026-12-15: no iframe) · Q6 sources after the step that searched; ui parts never interspersed inside grounded text · Q7 hand-written SVG · Q8 copied schema + equality test · Q9 table+bar+line · Q10 5 steps, 90 s, ≤ 4 ui parts, with a visible notice · Q11 pin `gemini-3.6-flash` (titles/suggestions stay `gemini-2.5-flash-lite`) · Q12 step 0 own PR · Q13 step 0.5 own PR · Q14 column-aligned · Q15 stub + mapping · Q16 model id in Langfuse only · Q17 neutral span names now.

**All YES questions answered by the user on 2026-12-14, all as recommended. No step is blocked.** Every step from 1 on ships behind its own flag, default off in production; flags are only turned on by the user (never by the implementer).

## Review Focus

1. **Signature-only empty-text parts** in a tool step (Gemini 3.x): dropping them turns the next step into a 400. Expect the follow-up request to contain the raw model `Content` byte-for-byte. Pinned in Task 0.1 and Task 0.5.3.
2. **Aborted turn** (client disconnects or Stop): the server must stop the model call, store what was shown with `status: interrupted`, and not write twice. Pinned in Task 1.4.
3. **Old conversations** (no `schemaVersion`) opened on the new frontend and new messages opened on an old frontend: both must render. Pinned in Task 1.3 and Task 1.6.
4. **Model returns invalid component args twice**: the message must still contain the data (markdown fallback), never an empty card. Pinned in Task 5.2.
5. **Parallel tool calls in one step** with a failing tool: each call gets exactly one result in emission order, the turn continues. Pinned in Task 3.1.

---

# Step 0 — SDK swap (`@google/generative-ai` → `@google/genai`), PR 1

Branch `feat/genui-step0-genai-sdk` from `origin/main`. Flag: none (pure refactor). Rollback: revert the PR / redeploy the previous Cloud Run revision. Includes the spec, review, HTML page and this plan (cherry-picked from `docs/genui-design`).

### Task 0.1: Gemini chat provider on `@google/genai`

**Files:**
- Modify: `backend/package.json` (remove `@google/generative-ai`, add `@google/genai ^3.9.0`)
- Modify: `backend/src/providers/GeminiProvider.ts`
- Modify: `backend/src/tools/registry.ts` (declarations typed with `FunctionDeclaration` from `@google/genai`, schemas as `parametersJsonSchema` plain JSON Schema)
- Modify: `backend/src/config/langfuse.ts` (`GeminiUsageMetadata` unchanged in shape)
- Test: `backend/src/providers/GeminiProvider.test.ts`, `backend/src/providers/GeminiProvider.tracing.test.ts`

**Interfaces:**
- Produces: `GeminiProvider` with the same public surface (`constructor(apiKey, { googleSearch? })`, `chatStream(history, message, executeFn): AsyncIterable<StreamItem>`, exports `TRUNCATION_NOTICE`, `REPETITION_NOTICE`).
- SDK calls: `new GoogleGenAI({ apiKey })`; primary and follow-up both use `ai.models.generateContentStream({ model, contents, config: { systemInstruction, maxOutputTokens: 15000, tools, toolConfig, abortSignal } })`; suggestions use `ai.models.generateContent({ model, contents, config: { systemInstruction, responseMimeType: 'application/json', responseJsonSchema, maxOutputTokens: 128, abortSignal } })` and `response.text`.

- [ ] **Step 1: Rewrite the mocks** — replace `vi.mock('@google/generative-ai')` with `vi.mock('@google/genai', () => ({ GoogleGenAI: vi.fn().mockImplementation(function () { return { models: { generateContentStream: mockGenerateContentStream, generateContent: mockGenerateContent } } }) }))`. Every existing `it(...)` keeps its name and expectation; assertions move from `getGenerativeModel`/`startChat` args to `generateContentStream.mock.calls[n][0]` (`config.systemInstruction`, `config.maxOutputTokens`, `config.tools`, `contents`). History assertion becomes `contents` = `[{role:'user',parts:[{text:'first message'}]},{role:'model',parts:[{text:'first reply'}]},{role:'user',parts:[{text:'second message'}]}]`.
- [ ] **Step 2: Add the signature regression test** `keeps a signature-only empty text part in the follow-up model content`: primary stream yields `{candidates:[{content:{parts:[{text:'', thoughtSignature:'sig-A'},{functionCall:{name:'get_hacker_news_briefing',args:{}}}]}}]}`; expect the follow-up call's `contents[contents.length-2]` to equal `{ role:'model', parts:[{text:'',thoughtSignature:'sig-A'},{functionCall:{name:'get_hacker_news_briefing',args:{}}}] }`.
- [ ] **Step 3: Add** `sends googleSearch and includeServerSideToolInvocations without casts`: with `googleSearch: true`, `config.tools` contains `{ googleSearch: {} }` and `config.toolConfig` equals `{ includeServerSideToolInvocations: true }`.
- [ ] **Step 4: Run** `cd backend && npx vitest run src/providers/GeminiProvider` — expect FAIL (provider still imports the old SDK).
- [ ] **Step 5: Port `GeminiProvider.ts`** to the calls in Interfaces; build `contents` explicitly (history + user message) instead of `startChat`; delete `SERVER_SIDE_TOOL_CONFIG` cast and the `googleSearch` cast; `visibleText` reads `part.thought` directly (typed in the new SDK). Stream chunks are `GenerateContentResponse`; `promptFeedback.blockReason` and `candidates[0].finishReason` are read the same way.
- [ ] **Step 6: Port `registry.ts`** — each `declaration` uses `parametersJsonSchema: { type: 'object', properties: {...}, required: [...] }` with lower-case JSON Schema types; `chatFunctionDeclarations: FunctionDeclaration[]` from `@google/genai`.
- [ ] **Step 7: Run** the provider tests and tracing tests — expect PASS (all old cases + 2 new).
- [ ] **Step 8: Commit** `refactor: move Gemini chat provider to @google/genai`.

### Task 0.2: Title generator on `@google/genai` + full verification

**Files:**
- Modify: `backend/src/providers/GeminiTitleGenerator.ts`
- Test: `backend/src/providers/GeminiTitleGenerator.test.ts`, `GeminiTitleGenerator.tracing.test.ts`

- [ ] **Step 1: Rewrite mocks** as in 0.1 (`models.generateContent` returning `{ text: 'My Title', usageMetadata: {...} }`). Expect FAIL.
- [ ] **Step 2: Port** to `ai.models.generateContent({ model: GEMINI_TITLE_MODEL, contents: prompt })`, title from `response.text ?? ''`.
- [ ] **Step 3: Verify the whole repo**: `cd backend && npm test && npm run lint && npx tsc --noEmit && npm run build && npm run format:check`; `cd frontend && npm test && npm run lint && npm run build && npm run format:check`; `cd e2e && npx playwright test`. Expect all green; `grep -r "@google/generative-ai" backend/src backend/package.json` prints nothing.
- [ ] **Step 4: Commit** `refactor: move title generator to @google/genai`, push, open PR 1.

---

# Step 0.5 — Neutral seams, PR 2

Branch `feat/genui-step05-neutral-seams` from `origin/main` after PR 1 merges. Flag: none (pure refactor). Rollback: revert / redeploy. Behaviour identical: two-pass rule, same notices, same suggestions, same SSE.

### Task 0.5.1: Neutral model types and tool registry

**Files:**
- Create: `backend/src/core/model.ts`
- Modify: `backend/src/tools/registry.ts` (no SDK import)
- Test: `backend/src/tools/registry.test.ts`

**Interfaces (Produces, `core/model.ts`):**
```ts
export type JsonSchema = { type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null' | Array<'string' | 'number' | 'integer' | 'boolean' | 'null'>; description?: string; properties?: Record<string, JsonSchema>; required?: string[]; items?: JsonSchema; enum?: Array<string | number>; additionalProperties?: false }
export interface ToolSpec { name: string; description: string; inputSchema: JsonSchema }
export interface ToolCall { callId: string; name: string; args: unknown }
export interface ToolResult { callId: string; name: string; result: unknown }
export interface Usage { input?: number; output?: number; reasoning?: number; cachedInput?: number; total?: number }
export interface ProviderState { readonly adapter: string; readonly data: unknown }
export type StopReason = 'complete' | 'tool_calls' | 'max_tokens' | 'content_filter' | 'other'
export type StepEvent =
  | { type: 'reasoning.delta'; text: string }
  | { type: 'text.delta'; text: string }
  | { type: 'tool_call'; call: ToolCall }
  | { type: 'builtin_tool'; tool: 'web_search'; phase: 'start' | 'end'; queries?: string[] }
  | { type: 'citations'; queries?: string[]; sources: { title: string; url: string }[] }
  | { type: 'step.end'; reason: StopReason; usage?: Usage; providerState: ProviderState; raw?: { stopReason?: string } }
export interface TranscriptMessage { role: 'user' | 'assistant'; content: string }
export interface StepRequest { system: string; history: TranscriptMessage[]; userMessage: string; previousSteps: { providerState: ProviderState; results: ToolResult[] }[]; tools: ToolSpec[]; builtinTools: 'web_search'[]; maxOutputTokens: number; reasoning: { summaries: boolean }; signal: AbortSignal }
export interface StructuredRequest { purpose: 'suggestions' | 'title'; system?: string; prompt: string; schema: JsonSchema; maxOutputTokens: number; signal: AbortSignal }
export interface ModelAdapter { readonly name: string; streamStep(req: StepRequest): AsyncIterable<StepEvent>; generateStructured(req: StructuredRequest): Promise<unknown> }
export class ModelBlockedError extends Error {}
```
- Registry produces `chatToolSpecs: ToolSpec[]` and keeps `createFunctionExecutor(ctx)`.

- [ ] **Step 1: Test** `registry.test.ts`: `chatToolSpecs` names equal `['save_english_mistake','get_english_mistakes','get_hacker_news_briefing','get_anthropic_news_briefing']`; every `inputSchema.type === 'object'`; `save_english_mistake.inputSchema.required` equals the 6 fields; `JSON.stringify(chatToolSpecs)` contains no `SchemaType`. Expect FAIL.
- [ ] **Step 2: Implement** `core/model.ts` and convert `registry.ts` to `ToolSpec` (same names, descriptions, properties). Run — PASS.
- [ ] **Step 3: Commit** `refactor: neutral tool specs and model contract`.

### Task 0.5.2: `AgentLoop` (two-pass rule, notices, suggestions) against a scripted adapter

**Files:**
- Create: `backend/src/core/AgentLoop.ts`, `backend/src/core/suggestions.ts` (moves `parseSuggestions` + limits), `backend/src/core/testing/ScriptedAdapter.ts`
- Move: `backend/src/providers/repetitionGuard.ts` → `backend/src/core/repetitionGuard.ts` (+ its test)
- Modify: `backend/src/config/langfuse.ts` (`toUsageDetails(usage?: Usage)`; delete `GeminiUsageMetadata`)
- Test: `backend/src/core/AgentLoop.test.ts`, `backend/src/core/AgentLoop.tracing.test.ts`, `backend/src/core/suggestions.test.ts`, `backend/src/config/langfuse.test.ts`

**Interfaces:**
- Produces: `class AgentLoop implements AIProvider { constructor(adapter: ModelAdapter, options: { webSearch: boolean; now?: () => Date }) }`; `TRUNCATION_NOTICE`, `REPETITION_NOTICE` re-exported from `core/AgentLoop.ts` with today's exact strings.
- `ScriptedAdapter(steps: StepEvent[][], structured?: unknown | Error)` records every `StepRequest` in `.requests`.
- Langfuse spans: per step a generation `model-step` (`model`, `metadata.provider = adapter.name`, usage); suggestions `suggestions`; tool spans `tool:<name>` (unchanged).

- [ ] **Step 1: Port behaviour tests to the core**, one per existing provider case, using `ScriptedAdapter`: `yields text deltas in order`, `includes current JST datetime in the system prompt`, `passes maxOutputTokens 15000`, `throws on content_filter step end`, `appends TRUNCATION_NOTICE on max_tokens when text was shown`, `runs a second step only when step 1 had tool calls and no text`, `passes step 1 providerState and results to step 2 unchanged`, `stops and yields REPETITION_NOTICE when text loops (aborts the signal)`, `yields suggestions from generateStructured after a non-empty reply`, `aborts suggestions after 5 s and keeps the reply`, `skips suggestions for an empty reply`, `does not fail the reply when suggestions throw`, `requests web_search only when webSearch is true`. Expect FAIL.
- [ ] **Step 2: Implement** `AgentLoop.chatStream` with the same control flow as today's provider; `step.end.reason === 'content_filter'` → throw `ModelBlockedError`. Run — PASS.
- [ ] **Step 3: Tracing tests** `records a model-step generation with provider metadata and usage`, `records a tool span with args and output`, `records a second model-step for the follow-up`, `names the suggestion span suggestions`. Implement, PASS.
- [ ] **Step 4: Commit** `refactor: add provider-neutral AgentLoop`.

### Task 0.5.3: `GeminiAdapter` + composition root + stub adapter

**Files:**
- Create: `backend/src/providers/gemini/GeminiAdapter.ts`, `backend/src/providers/gemini/config.ts` (moved from `config/gemini.ts`), `backend/src/providers/gemini/mapping.ts` (finishReason/usage/parts → step events)
- Create: `backend/src/core/ModelTitleGenerator.ts` (uses `generateStructured({ purpose:'title', schema:{type:'object',properties:{title:{type:'string'}},required:['title']} })`, same 50/40-char fallbacks)
- Create: `backend/src/providers/StubModelAdapter.ts`
- Delete: `GeminiProvider.ts`, `GeminiTitleGenerator.ts`, `StubAIProvider.ts` (+ their tests, whose Gemini-specific cases move to adapter tests)
- Modify: `backend/src/app.ts`, `backend/src/index.e2e.ts`
- Test: `backend/src/providers/gemini/GeminiAdapter.test.ts`, `mapping.test.ts`, `backend/src/core/ModelTitleGenerator.test.ts`, `backend/src/providers/StubModelAdapter.test.ts`, `backend/src/app.test.ts`

**Interfaces:**
- `new GeminiAdapter(apiKey: string)`; `name = 'gemini'`; `ProviderState.data = { contents: Content[] }` (raw model `Content` of every step so far).
- `mapFinishReason(raw: string | undefined, hadToolCalls: boolean): StopReason` — `STOP`→`complete`/`tool_calls`, `MAX_TOKENS`→`max_tokens`, `SAFETY|RECITATION|LANGUAGE|PROHIBITED_CONTENT|BLOCKLIST|SPII`→`content_filter`, else `other`; `promptFeedback.blockReason` → `content_filter`.
- `mapUsage(u): Usage` — `promptTokenCount→input`, `candidatesTokenCount→output`, `thoughtsTokenCount→reasoning`, `cachedContentTokenCount→cachedInput`, `totalTokenCount→total`.
- `StubModelAdapter`: one step `text.delta 'This '`, `text.delta 'is a stub reply.'`, `step.end complete`; `generateStructured` → `{ suggestions: [] }` for suggestions, `{ title: prompt.slice(0, 40) }` for titles.
- `app.ts`: `new AgentLoop(new GeminiAdapter(key), { webSearch: true })`, `new ModelTitleGenerator(sameAdapter)`.

- [ ] **Step 1: Adapter tests** (mocked `@google/genai`): `maps thought text to nothing in step 0.5 (no reasoning requested)`, `maps text parts to text.delta`, `maps functionCall to tool_call with synthesised callId when id is absent`, `keeps a signature-only empty text part in providerState and replays it byte-for-byte`, `sends functionResponse parts with the call name in the next step`, `sends googleSearch + includeServerSideToolInvocations when builtinTools has web_search`, `maps tools to parametersJsonSchema`, `uses responseJsonSchema for generateStructured`, `uses the chat model id for streamStep and the lite model for structured`. Mapping tests for every finishReason row and usage field. Expect FAIL.
- [ ] **Step 2: Implement** adapter + mapping. PASS.
- [ ] **Step 3: Title + stub + app tests**: `ModelTitleGenerator returns trimmed title ≤ 50 chars`, `falls back to message.slice(0, 40) on error`, `StubModelAdapter yields the stub reply`, `createApp wires AgentLoop with GeminiAdapter by default`. Implement, PASS.
- [ ] **Step 4: Neutrality check** — `grep -rln "@google/genai" backend/src | grep -v providers/gemini/` prints nothing; `grep -rn "gemini" backend/src/core backend/src/routes backend/src/tools` prints nothing.
- [ ] **Step 5: Full verification** (same commands as 0.2 step 3) — all green; e2e unchanged.
- [ ] **Step 6: Commit** `refactor: Gemini behind ModelAdapter; stub adapter for e2e`, push, open PR 2. PR body notes the Langfuse span renames (Q17).

---

# Step 1 — Parts envelope, text only, PR 3

Flag: `GENUI_PROTOCOL_V2` (backend env, default off ⇒ the server answers v1 even when the client sends `protocol: 2`). The new frontend always asks for v2 and renders whichever version `meta`/`message.start` reports; the Stop button appears only on v2 streams. Firestore writes `parts` + `schemaVersion: 2` only when the flag is on. Rollback: flag off; or redeploy previous revisions. No data migration (old docs normalised on read).

### Task 1.1: Core yields parts
**Files:** Create `backend/src/core/parts.ts` (`Part`, `PartEvent`, `PartAssembler`); modify `AgentLoop.ts` to expose `run(req): AsyncIterable<PartEvent>` and keep `chatStream` as a v1 view over it. **Test:** `parts.test.ts`: `opens one text part per contiguous text run`, `part.end carries the final text`, `message.end {status:'complete'}`, `max_tokens → message.end {status:'complete', reason:'max_tokens'}` plus truncation notice text in v1 view only.
- Produces: `type Part = { id: string; index: number; type: 'text'; text: string }` (union extended in later steps); `type PartEvent = {type:'message.start'} | {type:'part.start'; part: Omit<Part,'text'> & {type:'text'}} | {type:'part.delta'; id: string; text: string} | {type:'part.end'; part: Part} | {type:'suggestions'; items: string[]} | {type:'message.end'; status:'complete'|'interrupted'|'error'; reason?: EndReason}`.
- [ ] failing tests → implement → pass → commit `feat: core emits typed parts`.

### Task 1.2: Route speaks v2 when asked
**Files:** `backend/src/routes/conversations.ts`, `backend/src/models/api.ts`. **Test:** `conversations.test.ts`: `streams v2 events when body.protocol is 2`, `keeps v1 events when protocol is absent`, `writes parts, content and schemaVersion 2 for v2 and v1 requests alike`.
- [ ] failing tests → implement → pass → commit.

### Task 1.3: Firestore read normalisation
**Files:** `backend/src/services/firestore.ts`. **Test:** `getMessages returns one synthesised text part for a doc without schemaVersion`, `returns stored parts for schemaVersion 2`, `addMessage stores parts + content in one write`.
- [ ] failing tests → implement → pass → commit.

### Task 1.4: Abort → interrupted
**Files:** route + `AgentLoop` (signal from `req.on('close')`). **Test:** `client disconnect aborts the adapter signal`, `persists shown text with status interrupted exactly once`, `no suggestions after abort`.
- [ ] failing tests → implement → pass → commit.

### Task 1.5: Frontend v2 parser + reducer
**Files:** `frontend/src/api.ts`, `frontend/src/types.ts`, create `frontend/src/hooks/partsReducer.ts`, modify `useChatStream.ts`. **Test:** `api.test.ts`: `parses v2 SSE events`; `partsReducer.test.ts`: `applies part.start/delta/end in order`, `ignores deltas for unknown ids`, `message.end interrupted keeps text`.
- [ ] failing tests → implement → pass → commit.

### Task 1.6: `AssistantMessage` renders text parts identically + Stop button
**Files:** create `frontend/src/components/AssistantMessage.tsx`; modify `MessageList.tsx`, `ChatPage.tsx`. **Test:** `renders text parts with MarkdownMessage exactly like v1 content`, `renders a v1 message (content only) as one text part`, `Stop aborts the stream and shows the interrupted text`. e2e unchanged and green.
- [ ] failing tests → implement → full verification → commit, push, PR 3. PR body: as-is/to-be screenshots (identical) + Stop button image.

---

# Step 2 — Activity + notices, PR 4 (Q3 answered)

Flag: `GENUI_ACTIVITY` (backend env, default off ⇒ no activity parts, v1 notices). Needs the env var set in production to turn on: **stop and ask before any env change**. Rollback: unset the flag.

### Task 2.1: Activity parts from tool calls
**Files:** `core/parts.ts` (`ActivityPart {type:'activity'; tool: string; label: string; status:'running'|'done'|'error'; durationMs?: number}`), `core/AgentLoop.ts`, `tools/registry.ts` (`hidden: true` on `save_english_mistake`; progress label from `emitProgress`). **Test:** `emits running→done activity around a visible tool`, `emits nothing for save_english_mistake`, `web_search builtin_tool start/end → activity tool "web_search"`, `flag off → no activity parts`.
- [ ] failing → implement → pass → commit.

### Task 2.2: Notice parts
**Files:** `core/parts.ts` (`NoticePart {type:'notice'; kind:'truncated'|'repetition'|'step_limit'|'deadline'}`). **Test:** `v2 gets a notice part instead of inline notice text`, `v1 view still appends TRUNCATION_NOTICE`.
- [ ] failing → implement → pass → commit.

### Task 2.3: Frontend activity row + group + notice
**Files:** create `ActivityRow.tsx`, `NoticeRow.tsx`. **Test:** `running activity shows spinner and label`, `consecutive activities collapse to "Used 2 tools"`, `notice renders the v1 wording`. e2e: stub adapter gains a scripted tool turn → `Searched the web` row visible.
- [ ] failing → implement → full verification → PR 4 with as-is/to-be images.

---

# Step 3 — Multi-step loop, PR 5 (Q10 answered)

Flag: `AGENT_MAX_STEPS` (default `2` ⇒ today's two-pass behaviour; Q10 sets 5 in production), deadline `AGENT_TURN_DEADLINE_MS` default 90000. Rollback: set `AGENT_MAX_STEPS=2`.

### Task 3.1: Loop replaces the no-text rule
**Files:** `core/AgentLoop.ts`. **Test:** `continues after a step with text and tool calls`, `tool in step 2 runs and step 3 answers`, `stops at AGENT_MAX_STEPS with message.end reason step_limit and a notice`, `parallel calls: one result per callId in emission order, failing tool returns {error}`, `deadline aborts with reason deadline`, `max_tokens mid-loop ends the turn`. Gemini adapter: `providerState round trip with a signature on an empty-text part across 3 steps`.
- [ ] failing → implement → pass → full verification → PR 5.

---

# Step 4 — Reasoning summaries + sources, PR 6 (Q2, Q5, Q6, Q11 answered)

Flags: `GENUI_REASONING`, `GENUI_SOURCES` (backend env, default off). Q11 model pin (`gemini-3.6-flash`, the model `gemini-3.5-flash` already routes to) lands as its own commit in this PR. Rollback: flags off.

### Task 4.1: Reasoning parts
**Files:** `core/parts.ts` (`ReasoningPart {type:'reasoning'; summary: string; durationMs: number}`), `AgentLoop.ts`, Gemini adapter (`thinkingConfig.includeThoughts` when `reasoning.summaries`). **Test:** core `maps reasoning events to a reasoning part, never to text`, `caps summary at 8000 chars with …`; adapter `thought parts become reasoning.delta`, `signature-only thought parts emit nothing`.
- [ ] failing → implement → pass → commit.

### Task 4.2: Sources parts
**Files:** `core/parts.ts` (`SourcesPart {type:'sources'; queries?: string[]; sources: {title:string; url:string}[]; attribution?: {provider:string; html:string}}` — set only by the Gemini adapter, required by Google's grounding terms), adapter grounding → `citations`. **Test:** core `citations after the searching step become one sources part in sequence`, `≤ 20 sources, http(s) urls only`; adapter `groundingChunks.web → sources`, `webSearchQueries → queries`, `searchEntryPoint.renderedContent → attribution only when enabled`.
- [ ] failing → implement → pass → commit.

### Task 4.3: Frontend reasoning row + source chips (+ inline attribution)
**Files:** `ReasoningRow.tsx`, `SourceChips.tsx`, `SearchSuggestions.tsx` (inline Shadow DOM, sanitized by `searchSuggestions.ts`). **Test:** `collapsed shows "Thought for Ns"`, `while open shows the latest **Heading**`, `empty summary not expandable`, `chips show title + domain and open in a new tab with rel=noopener`, `attribution renders inline in a shadow root without scripts`.
- [ ] failing → implement → full verification → PR 6 with as-is/to-be images.

---

# Step 5 — Tables, PR 7

Flag: `GENUI_UI_COMPONENTS=table` (backend env, default empty ⇒ no render tools). Rollback: unset.

### Task 5.1: Catalog + portable schema
**Files:** add `zod` to backend and frontend; create `backend/src/ui/catalog.ts` and `frontend/src/ui/catalog.ts` (identical); `backend/src/ui/catalog.test.ts`. **Test:** `valid table passes`, `row length ≠ columns length fails`, `> 200 rows fails`, `props > 64 KB fails`, `toJSONSchema output uses only the portable subset (no additionalProperties schemas, no patternProperties, optionals nullable)`, `frontend copy is byte-identical`.
- [ ] failing → implement → pass → commit.

### Task 5.2: `render_table` tool + validation + fallback
**Files:** `core/renderTools.ts`, `core/AgentLoop.ts`, `core/fallback.ts` (GFM table from props). **Test:** `valid call → ui part with normalised props and server-built fallbackText`, `invalid → tool result {ok:false, errors(≤5)} and one retry`, `second failure → no ui part, model told to write a markdown table`, `> 4 ui parts → drop from the end, keep fallbackText in content`, `history stand-in "[table "<title>": columns …, N rows]" + fallbackText`.
- [ ] failing → implement → pass → commit.

### Task 5.3: Table renderer
**Files:** `frontend/src/components/ui/TableCard.tsx`, `UiPart.tsx` (unknown component / newer version / invalid → fallback markdown). **Test:** `real table with caption and th scope=col`, `numeric columns right-aligned`, `show all N rows after 20`, `invalid props render fallbackText`. Stub adapter scripted table turn; e2e asserts `getByRole('table')`.
- [ ] failing → implement → full verification → PR 7 with as-is/to-be images.

---

# Step 6 — Charts, PR 8 (Q4, Q6 answered)

Flag: `GENUI_UI_COMPONENTS=table,chart`. Rollback: back to `table`.

### Task 6.1: `render_chart` + data-provenance rule
**Files:** `catalog.ts` (chart schema), `core/renderTools.ts`. **Test:** `valid bar/line passes`, `series length ≠ x length fails`, `stacked only for bar`, `rejected when the turn had no data-bearing tool/search and user messages contain no numbers` (Q4), `ui part never placed inside a grounded text run` (Q6).
- [ ] failing → implement → pass → commit.

### Task 6.2: SVG bar/line + Show table
**Files:** `frontend/src/components/ui/BarChart.tsx`, `LineChart.tsx`, `ChartCard.tsx`. **Test:** `role="img" with accessible name from title`, `Show table toggles TableCard with the same data`, `series distinguished by dash/marker`, `renders within max-w-full at 375 px`. e2e asserts `getByRole('img', { name })`.
- [ ] failing → implement → full verification → PR 8 with as-is/to-be images.

---

## As built: step 0.5 (PR 2) differences from the tasks above

- The `model-step` generation span (model, raw input, output, usage, `metadata.provider`) is owned by the adapter, as spec 12.5 says, not by `AgentLoop`; the core owns `tool:<name>` spans and the `generate-title` parent span. Structured calls are traced as `suggestions` / `title`.
- `StepEvent` and `StepRequest` contain only what step 0.5 uses (`text.delta`, `tool_call`, `step.end`; no `reasoning`, `builtin_tool`, `citations` yet). Later steps add them with their tests. `Usage` has no `cachedInput` yet.
- `content_filter` keeps today's set (`SAFETY`, `RECITATION`, `LANGUAGE`, prompt `blockReason`) for behaviour parity; other finish reasons map to `other`. Widening the set is a behaviour change for a later step.
- `toolConfig.includeServerSideToolInvocations` is sent only with `googleSearch` (before: always on the follow-up call; production always enables search, so requests are unchanged there).
- A `functionResponse` carries Gemini's `functionCall.id` when Gemini sent one.
- Titles use `generateStructured` with `{ title: string }`; e2e keeps `StubTitleGenerator`.
- `FunctionExecutor` results are `Record<string, unknown>` (since step 0).

## As built: step 1 (PR 3) differences from the tasks above

- v2 is used only when `GENUI_PROTOCOL_V2=true` **and** the client sends `protocol: 2`; otherwise every request (including from the new frontend) gets v1 and the v1 write path (`addMessage`) is unchanged. Only v2 streams write `schemaVersion: 2` docs (`newMessageId` + one `addAssistantMessage` set). `getMessages` always returns `parts` for assistant messages (a single synthesised text part for old docs) and `status` when stored.
- Cancellation is v2-only: `res.on('close')` before the response ended aborts the turn; the shown text is stored once with `status: 'interrupted'` and `message.end {status:'interrupted', reason:'cancelled'}` is attempted. v1 streams keep running to completion after a disconnect, as before.
- Truncation/repetition notices stay inline text inside the text part (notice parts come in step 2). No `notice` part for interruptions yet.
- `progress` events are still sent on v2 streams until activity parts replace them (step 2).
- The frontend keeps rendering `content` (now derived from text parts); a separate `AssistantMessage` component is introduced when the first non-text part type arrives.
- Switching away from a streaming conversation (`abandon`) does **not** abort it: it keeps finishing in the background as today. Spec 4.4 suggested aborting; that would cut answers off, so it is left for an explicit decision.
- e2e: `.env.e2e` sets `GENUI_PROTOCOL_V2=true`; `StubModelAdapter` streams a slow reply for messages starting with `/slow` (e2e Stop test).

## As built: step 2 (PR 4) differences from the tasks above

- Activity and notice parts appear only when **both** `GENUI_PROTOCOL_V2=true` and `GENUI_ACTIVITY=true` and the client asks for v2. Otherwise the output is exactly step 1's (v1 chunks / v2 text parts with inline notice text, tool `progress` events).
- `AgentLoop` always yields neutral `activity` (start/end with label, status, duration) and `notice` items; the route decides how to render them. Labels live in the registry (`toolActivity`): `save_english_mistake` hidden; `get_english_mistakes`, HN, Anthropic news, `web_search` shown with running/done labels; unknown tools get a generic label. A tool result containing `error` marks the activity `error`.
- Web search: the Gemini adapter maps server-side `toolCall`/`toolResponse` parts with `toolType: GOOGLE_SEARCH_WEB` to `builtin_tool` start/end; if a step was grounded without those parts, `groundingMetadata.webSearchQueries` reports the search once. Search queries and sources stay for step 4.
- Notice kinds in this step: `truncated`, `repetition` (step 3 adds `step_limit`/`deadline`). No notice part for interruptions.
- With activity parts on, tool `progress` events are not sent; the initial "Analyzing your message..." progress stays until the first part arrives.
- Frontend: `AssistantParts` renders messages that have non-text parts; text-only messages keep the old single balloon. Consecutive finished activities collapse to an expandable "Used N tools"; a running one shows its label with a spinner.
- e2e: `.env.e2e` sets `GENUI_ACTIVITY=true`; `StubModelAdapter` scripts `/search` (web search activity) and `/truncate` (max_tokens notice).

## As built: step 3 (PR 5) differences from the tasks above

- Flag: `AGENT_MAX_STEPS` unset or not a positive integer keeps the exact two-pass flow (no "default 2"). A positive integer (Q10: 5) turns on the bounded loop with the turn deadline `AGENT_TURN_DEADLINE_MS` (default 90 000) and a 15 s per-tool timeout (`core/limits.ts`).
- In the loop, a step's tool calls are collected while it streams (activity start shown on arrival) and run in parallel after `step.end`; each call gets exactly one result in emission order (`{ error }` for a rejected or timed-out tool). Every completed step's `providerState` is passed forward unchanged.
- Step limit: the last step's calls are not run; their activities end as `error`; notice `⚠️ Stopped after N tool steps.`, `message.end.reason: 'step_limit'`.
- Deadline: aborts the model call and waiting tools; notice `⚠️ Stopped after 90 s.`, `reason: 'deadline'`, no suggestions.
- `max_tokens` in a step with tool calls continues the loop (same as the two-pass rule); without tool calls it ends with the truncation notice and `reason: 'max_tokens'`.
- Notice items carry their text; limit notices render inline (v1 / activity off) or as notice parts (activity on).
- The "≤ 4 ui parts" limit (Q10) is enforced in step 5, where ui parts arrive.
- The Gemini adapter still hides text that shares a chunk with a function call in the first step only (unchanged quirk).
- e2e: `.env.e2e` sets `AGENT_MAX_STEPS=5`, `AGENT_TURN_DEADLINE_MS=4000`; the e2e entry reads the same env as the app; stub scripts `/multi`, `/loop`, `/stall`.

## As built: step 4 (PR 6) differences from the tasks above

- Flags: `GENUI_REASONING=true` makes `AgentLoop` request thought summaries (`thinkingConfig.includeThoughts`) and the route stream reasoning parts; `GENUI_SOURCES=true` makes the route stream sources parts. Both need a v2 client (`GENUI_PROTOCOL_V2`); they do not depend on `GENUI_ACTIVITY`. With a flag off, the items are ignored exactly as before.
- Q11: `GEMINI_CHAT_MODEL = 'gemini-3.6-flash'` (config constant only; no env or secret).
- Reasoning: summary capped at 8 000 chars (ellipsis), `durationMs` measured by the core from the first summary delta to the next part; signature-only thoughts emit nothing; reasoning text never enters the reply, history or suggestions.
- Sources: one sources part per searching step, placed right after that step's text; sources deduplicated by URL, http(s) only, at most 20. Chips show title + domain and open in a new tab with `rel="noopener noreferrer"`; no click tracking.
- Attribution (Google Search Suggestions, `searchEntryPoint.renderedContent`): set only by the Gemini adapter, sent live in the sources part and rendered inline, the way Google's web example does, inside an open Shadow DOM so its CSS and ours can't leak into each other. `sanitizeSearchSuggestions` parses it in an inert `<template>`, removes script-capable elements (script, iframe, object, embed, form controls, link, meta, base, foreignObject, SVG animate/set), `on*` handlers and non-http(s) URLs, and adds `target="_blank" rel="noopener noreferrer"` to links; Google-style markup and CSS are otherwise unchanged. The widget spans the width of the answer column. No iframe (user follow-up 2026-12-15). It is **never stored** (`PartAssembler.storedParts`), because the grounding terms forbid storing Search Suggestions; reloaded history shows stored text and chips without the widget.
- Open terms points for the user: grounded text may be stored in chat history for up to 2 years (corgi has no retention limit today); resolved: the user chose inline rendering, so no iframe; 2-year retention of grounded text is a separate later task.
- Q6 "ui parts never interspersed inside grounded text": no ui parts exist yet; handled in step 5 (ui parts follow their step's text and sources).
- e2e: `.env.e2e` sets `GENUI_REASONING=true`, `GENUI_SOURCES=true`; stub scripts `/think` and `/grounded` (the Search Suggestions HTML in the stub is a stand-in, not Google's).

## As built: step 5 (PR 7) differences from the tasks above

- Flag: `GENUI_UI_COMPONENTS` is a comma list; only `table` is known in this step (unknown names are ignored, empty or unset = off). `render_table` is offered **only in the multi-step loop** (`AGENT_MAX_STEPS` set), because a retry and the ui placement need step boundaries; with the two-pass flow the flag has no effect. ui parts are streamed only to v2 clients that send `components: ['table']` with `protocol: 2`; other clients (v1, or a cached older v2 frontend) get the server-built markdown fallback as text, so no data is lost while an old PWA is still open.
- Q14 as built: rows are `{ cells: (string | number | null)[] }[]`, not `cell[][]`. Firestore cannot store an array directly inside an array (found by the e2e reload check); rows are still column-aligned and one Zod schema (`ui/catalog.ts`) serves tool args, the stream, storage and the client. A catalog test asserts the normalised props contain no array-in-array.
- Portable schema: `z.toJSONSchema(tableProps)` is converted by `ui/portableSchema.ts`, which drops `$schema` and throws on anything outside the subset (fixed-key objects with `additionalProperties: false`, every key required, nullable as `anyOf [..., {type: null}]`, `enum`, `items`, `minItems`/`maxItems`/`minLength`/`maxLength`). Gemini enforces `minItems`/`maxItems` and ignores string lengths, so the server re-checks every limit. Row-length, 64 KB and finite-number checks live in Zod refinements (not in the tool schema).
- Validation and retry: the first invalid call gets `{ ok: false, errors (≤ 5), next: "Fix these errors and call render_table once more." }`; the second gets `next: "Do not call render_table again. Write the table as a markdown table in your reply instead."` and the tool is withdrawn for the rest of the turn.
- Limit (Q10): at most 4 ui parts per message; later valid calls are answered `{ ok: true, next: ... }` and their fallback markdown is streamed as text.
- Placement (Q6): render calls are handled after their step ends, so a ui part always follows that step's text and its sources part and never splits a text run. Render calls are not run as functions, show no activity row, and still render at the step limit before the notice.
- Content and history: `content` = text parts + `\n\n` + fallbackText + `\n\n` (copy and v1 clients); the model history replays a ui part as `[table "<title>": columns A, B; N rows]` + fallbackText. fallbackText is built by the server from validated props (cells escaped as plain text).
- Frontend: `TableCard` (real `<table>`, visually hidden caption = title + caption as the accessible name, `th scope=col`, numeric columns right-aligned with tabular numbers, horizontal scroll with a sticky first column, "Show all N rows" after 20), lazy-loaded with Zod (+1.4 KB main bundle; 27 KB gzip chunk on first table). A message with a ui part spans the full width. Invalid props, unknown components or newer versions render the fallback markdown.
- Not enforced: the 256 KB whole-document budget; the worst case (4 tables at 64 KB props plus their fallbacks and text) stays well under Firestore's 1 MiB limit.
- e2e: `.env.e2e` sets `GENUI_UI_COMPONENTS=table`; stub script `/table` calls `render_table` when it is offered and writes the markdown table otherwise.

## As built: step 6 (PR 8) differences from the tasks above

- Flag: `GENUI_UI_COMPONENTS=table,chart` (either name alone also works). `render_chart` takes `kind: bar | line` and produces a `bar_chart` or `line_chart` ui part; like tables it is offered only in the multi-step loop and streamed only to clients that declare the component (`components` on the stream, `?components=` on history), otherwise its markdown fallback (the chart as a table) is sent.
- Chart props as built: `kind`, `title` (required, the accessible name), `x { label, type: category | time, values (2–500) }`, `series [{ label, values (number | null, one per x) }]` (1–6), `yLabel | null`, `unit | null` (≤ 12), `stacked | null` (bar only). Server checks: series length = x length, stacked only for bar, at least one value, ≤ 64 KB. No array is directly inside an array (Firestore).
- Q4 as built: the tool description says "never numbers from memory", and the server rejects a `render_chart` call with a tool error unless, before that call in the same turn, a web search ran (built-in search event or citations), a data tool (`get_english_mistakes`, `get_hacker_news_briefing`, `get_anthropic_news_briefing`) returned without an error in an earlier step, or a user message (this one or an earlier one) contains a digit. A data tool called in the same step as the chart does not count (the model had not seen its result). Tables are not subject to Q4. A refusal does not count toward the one-retry rule.
- Shared with tables: one retry per tool, the 4-part limit, the 384 KiB storage budget, Q6 placement after the step's text and sources, history stand-in `[line chart "<title>": x Year; series A, B; N points]` + fallback, and the plain-text copy if a reply cannot be stored.
- Frontend: hand-written SVG (Q7), `viewBox 0 0 320 200`, `width="100%"` (16:10, fits 375 px); `role="img"` named by the title; y ticks at 1/2/5 steps with compact labels; up to 6 x labels; line series differ by color, dash and marker shape (markers up to 40 points), lines break at missing values; bar series differ by color and stripe pattern, grouped or stacked (positive and negative stacks separately); legend list; tap or click shows the values at that x in a polite live region; "Show table" toggles a `TableCard` of the same data. Charts ride in the lazy ui chunk (+3 KB gzip).
- e2e: `.env.e2e` sets `GENUI_UI_COMPONENTS=table,chart`; stub script `/chart` calls `render_chart` when offered (a message with digits passes Q4; `/chart` alone is refused) and writes the markdown table otherwise.

## Out of scope

Step 7 (remove v1 protocol and flags); second real adapter (Q15); metric cards / pie (Q9); storing tool calls/results for later turns (spec 8.4 "optional later"); Interactions API.
