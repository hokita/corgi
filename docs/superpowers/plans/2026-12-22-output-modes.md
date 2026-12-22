# Output Modes (Tools / OpenUI Lang / A2UI) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user pick, per chat, how the model produces Generative UI: the current render_* tools (default, unchanged), OpenUI Lang, or A2UI 1.0. All three end up as the same validated UI parts and render with the same components, so the modes can be compared in practice.

**Architecture:** The two new modes are *text formats*. The model writes a fenced block (```` ```openui-lang ```` or ```` ```a2ui ````) inside its normal reply, with no render tools offered. A server-side `BlockExtractor` holds the block back from the stream. A per-mode decoder turns it into `{component, args}` pairs, and the existing `RenderSession` validates them with the zod schemas in `backend/src/ui/catalog.ts`. The result is emitted as the same `UiItem` the tools path emits. Storage, SSE, history and the frontend renderer stay unchanged. Anything that fails becomes a notice plus the block shown as inert code text.

**Tech Stack:** Node/Express/TypeScript backend, zod 4, `@openuidev/lang-core` 1.3.1 (MIT; parser only), A2UI 1.0 (Apache-2.0 spec; no runtime dependency), React/Vite frontend, Vitest, Playwright + Firebase emulators.

**Spec:** this file plus `/tmp/corgi-output-modes/plan.html` (same content, with the as-is and to-be images). The base is origin/main at `7f361da60955e9f4b598be506926be7cf3ce0cc7`. The token measurements are in `/tmp/corgi-openui-tokens/REPORT.md`.

---

## 0. The request, in the user's terms

The user wants to try the two Generative UI formats that are getting attention, OpenUI Lang and Google's A2UI, in corgi itself, next to what corgi already does. They want to judge which works best on real questions. Concretely:

1. **Tools** (today's render_* tool calls) stays the default and behaves exactly as now.
2. **OpenUI** and **A2UI** modes cover the same five components (table, bar/line chart, flowchart/state diagram, sequence diagram, flashcards). They render inside the message balloon with the existing cards.
3. A selector (Tools / OpenUI / A2UI) chooses the mode and is remembered.
4. The server validates every new-mode output. Anything that does not parse or validate falls back safely to plain text. Raw HTML from the model is never rendered.

### Proposed out of scope (correct me)

- Progressive rendering of a half-streamed block. The card appears when the block closes, and an activity row shows "Building table…" meanwhile.
- Interactive A2UI (userAction, buttons, text fields, two-way data binding), A2UI's basic catalog, OpenUI `$state`, `Query`, `Mutation` and actions. Only the five display components are covered.
- The A2UI Agent SDK, A2A transport, the `@a2ui/react` renderer, and `@openuidev/react-lang`. The frontend keeps its own cards.
- A "compare" button that runs one prompt in all three modes at once. Compare by switching modes or opening three chats.
- Migrating old messages, and changing title or suggestion generation.
- Any change to tools mode beyond moving the description strings so the new modes can reuse them.

## Global Constraints

- Default output mode is `tools`. Missing, unknown or disabled values resolve to `tools`.
- Tools-mode request payloads (system prompt, tool list, step flow) stay byte-identical to today. A test pins this.
- One source of truth: component props are validated only by `validateTable`, `validateChart`, `validateDiagram`, `validateSequence` and `validateFlashcards` in `backend/src/ui/catalog.ts`. Mode prompts are generated from the same zod schemas.
- Raw model block text never reaches the client except as the body of a code fence in the fallback. That fence is longer than any backtick run in the text.
- Caps: `MAX_BLOCK_BYTES = 96 * 1024` (raw block), `MAX_FALLBACK_SOURCE_CHARS = 2000`, OpenUI `MAX_OPENUI_STATEMENTS = 32`, `MAX_OPENUI_DEPTH = 24`, A2UI `MAX_A2UI_MESSAGES = 8`, `MAX_A2UI_COMPONENTS = 32`. Existing caps still apply through `RenderSession`: `MAX_UI_PARTS = 4`, `MAX_UI_STORAGE_BYTES = 384 KiB`, `MAX_UI_PROPS_BYTES = 64 KiB`.
- Feature flags: backend `GENUI_OUTPUT_MODES` (comma list of `openui,a2ui`) and frontend `VITE_GENUI_OUTPUT_MODES` (same list). Both are empty in production until the last PR.
- `@openuidev/lang-core` is pinned to exactly `1.3.1`. Its postinstall telemetry is disabled everywhere `npm ci` runs: `OPENUI_TELEMETRY_DISABLED=1` and `DO_NOT_TRACK=1` in `ci.yml`, `backend.yml` and both `Dockerfile` stages.
- No code comments. No lint or type suppressions (user rule).
- Red/green TDD for every task (user rule).

## Review Focus

1. **A fence split across stream chunks** (```` ` ```` in one delta, ```` ``openui-lang ```` in the next). Expected: no partial fence leaks to the client. Pinned in Task 3 (`splits the opening fence across deltas`).
2. **The model never closes the block, or the turn is cancelled or hits the deadline mid-block.** Expected: a notice plus the capped source as code, and the message is still stored. Pinned in Tasks 3 and 4 (`unclosed block at end`, `abort mid-block stores fallback`).
3. **A pathological OpenUI program** (deep nesting, or cyclic or unresolved references: lang-core issues #2024 and #1980). Expected: rejected by the pre-scan before lang-core runs, never a hang or a crash. Pinned in Task 5 (`rejects depth 25`, `rejects a cycle`).
4. **Repetitive table data inside a block falsely trips `RepetitionGuard`** (e.g. many identical `{cells: [null, null]}` rows). Expected: the guard sees only text outside blocks. Pinned in Task 4 (`identical rows in a block do not trip the repetition guard`).
5. **HTML or markdown injection in cell text or fallback source** (`<img src=x onerror=…>`, a ```` ``` ```` inside a label). Expected: rendered as literal text, no element created. Pinned in Task 4 (fallback fence) and Task 8 (E2E `/table-html`).

---

## 1. How it works today (read from origin/main 7f361da)

- **Catalog:** `backend/src/ui/catalog.ts` (mirrored byte-for-byte in `frontend/src/ui/catalog.ts`) defines zod schemas `tableProps`, `chartProps`, `diagramProps`, `sequenceProps` and `flashcardsProps`, plus validators, fallback-text builders and limits. Required-but-nullable fields (`.nullable()`) suit Gemini function calling.
- **Tools:** `backend/src/core/renderTools.ts` defines one `RenderTool` per component (spec from `portableSchema(z.toJSONSchema(...))`, `missingData` guards, `giveUp` text, `build()`). `RenderSession` enforces at most 2 invalid calls per tool before withdrawing it, `MAX_UI_PARTS` and `MAX_UI_STORAGE_BYTES`, and returns structured tool results ("Fix these errors and call render_table once more").
- **Loop:** `backend/src/core/AgentLoop.ts` `runSteps()` runs up to `AGENT_MAX_STEPS` (5 in production) steps. Render calls are handled in `renderCalls()`, and each one ends a step, so the follow-up sentence costs another model round-trip. Text deltas are streamed straight to the client and pass a `RepetitionGuard`. Turn state tracks `searched`, `fetchedData`, `fetchedMistakes` and `pastedMaterial` for the chart and flashcards guards.
- **Config:** `backend/src/app.ts` `agentLoopOptions()` reads `AGENT_MAX_STEPS` and `GENUI_UI_COMPONENTS`. A single `AgentLoop` instance serves every request, so options are process-wide today.
- **Parts & storage:** `backend/src/core/parts.ts` `PartAssembler.ui()` creates a `UiPart {component, version, props, fallbackText}`. `routes/conversations.ts` `streamV2()` streams `part.*` SSE events and stores parts on `conversations/{id}/messages/{id}` through `db.addAssistantMessage`, with a degraded plain-text copy if the write fails. History sent to the model uses `historyText()` (a summary plus fallback markdown).
- **Frontend:** `AssistantParts.tsx` renders parts in one balloon. `UiPartView.tsx` re-validates props with the frontend catalog and falls back to `MarkdownMessage(fallbackText)`. `MarkdownMessage` uses `rehype-raw` + `rehype-sanitize`.
- **Settings:** there is **no settings store**. Nothing is per-user beyond auth (`ALLOWED_EMAIL`, a single user) and `english_mistakes` keyed by uid. The only client persistence is `sessionStorage` for a draft and the open chat (`update/reloadState.ts`). Firestore rules deny all client access; everything goes through the backend Admin SDK. The UI has a header (menu, title, new chat, avatar menu) and a history drawer.
- **Tests:** Vitest unit tests per module (backend and frontend), with `ScriptedAdapter` and `StubModelAdapter` (slash-prefix scripted replies such as `/table` and `/chart`). The Playwright `dev` project runs against the auth and Firestore emulators plus the stub backend (`e2e/tests/tables.spec.ts` and others). CI is `ci.yml` (lint, typecheck, test, e2e, prod audit). Deploys are `backend.yml` (Cloud Run, env vars inline) and `frontend.yml` (Firebase Hosting).

## 2. Research findings (WebSearch, 2026-12-22)

| | OpenUI Lang | A2UI |
|---|---|---|
| Owner / licence | thesysdev; MIT (lang-core 1.3.1 `package.json` checked locally) | Google + community; Apache-2.0 |
| Maturity | lang-core 1.3.1 published 2026-12-17; fast-moving. Two open parser DoS bugs: #2024 (deep nesting throws RangeError), #1980 (unresolved or cyclic refs expand exponentially). | **1.0 stable, announced Nov 2026.** Official renderers: React, Angular, Lit, Flutter, SwiftUI (Compose still on 0.9.1). `@a2ui/react` + `@a2ui/web_core` support v0.9 to v1.0. |
| Format | Line-oriented DSL: `root = Stack([Table(...)])`, positional args | JSON messages. v1.0: `createSurface` (with `catalogId`, optional inline components and data model), `updateComponents`, `updateDataModel`, `deleteSurface`. v0.8 names (`surfaceUpdate`, `dataModelUpdate`, `beginRendering`) are legacy. |
| Custom components | `defineComponent` with zod props | **Custom catalogs are first-class:** a catalog is a JSON Schema with `$id` = `catalogId`, and a surface chooses one. So Diagram and Flashcards are allowed. |
| LLM prompting | `library.prompt()` generates a system prompt; an inline mode allows text + a fenced block | Prompt with the catalog. The SDK's "inference formats" are Express (a compact DSL, default) and Direct JSON, with the model writing blocks inside A2UI tags. JSONL over SSE on the wire. |
| Parser / validation | `createParser`, `createStreamingParser`; `ParseResult.meta.errors`, `unresolved`, `orphaned`, `incomplete` | Validate against the catalog schema; unknown component types are rejected. Agents are treated as untrusted; the client renders only catalog components. |
| Telemetry | **postinstall sends a PostHog event** (`dist/postinstall.cjs`, `fetch(captureUrl)`). Opt-out: `OPENUI_TELEMETRY_DISABLED`, `DO_NOT_TRACK`, `CI`. **Correction (PR2):** the runtime also contains sampled PostHog telemetry in `parser.parse` and prompt generation (it also runs `git config remote.origin.url` for a project hash). It is opt-in: it runs only when `OPENUI_RUNTIME_TELEMETRY_ENABLED` is truthy and neither disable flag is set, so it is off by default and the same opt-out env blocks it. | None found (no runtime dependency is planned). |

**Premise check: both hold.** A2UI supports custom catalogs, so a diagram and flashcards are allowed. Neither project is abandoned, and both licences are compatible. Two adjustments to the request's assumptions: A2UI's current wire format is **1.0** (`createSurface` / `updateComponents`), not the v0.8 `surfaceUpdate` / `beginRendering`. And OpenUI's generated prompt is unsuitable as-is (see §3.2), so corgi builds its own prompt and uses lang-core only to parse.

Not verified: no Gemini call was made to see whether `gemini-3.6-flash` reliably writes valid blocks in either format. Task 5 and Task 6 each start with a gated spike (countTokens + ≤5 small `generateContent` calls) before the decoder work.

## 3. Architecture per mode

### 3.1 Shared pipeline for the two text modes

```
Gemini stream ──text.delta──▶ BlockExtractor(fence) ──text──▶ RepetitionGuard ─▶ client (as today)
                                   │
                                   └─block(source)──▶ decoder (openui|a2ui) ──▶ [{component,args}]
                                                                                   │
                                     RenderSession.accept(component,args,context) ◀┘  (zod validate, caps, chart/flashcards guards)
                                                    │ ok                       │ fail
                                                 UiItem (same as tools)     notice + fenced source (inert text)
```

- **Prompting:** a system-prompt suffix only, built by `formatPrompt(mode, components)` from the zod JSON Schemas *with* descriptions and limits, plus each tool's usage rules (moved to a shared `guidance` string on each `RenderTool`). Render tools are **not** offered in the text modes. Chat tools (`save_english_mistake`, `get_english_mistakes`, HN and Anthropic briefings) and `googleSearch` stay. Structured output (`responseJsonSchema`) is rejected: it would force the whole reply to be JSON and conflicts with prose and tools.
- **Streaming:** `BlockExtractor` passes text through until a line starts with the mode's fence. It holds back the possibly partial last line, so a fence split across deltas never leaks. On open, the loop emits an activity start ("Building table…" once the component is known, or "Building UI…"). On close it decodes. Past `MAX_BLOCK_BYTES` it stops buffering, drains to the closing fence and falls back. At stream end with an open block, it falls back.
- **Validation:** decoders only translate syntax into `{component, args}`. All semantic validation goes through `RenderSession.accept()`, which is extracted from `handle()` so the tools and text paths share caps, storage budget, `missingData` guards (no chart without data, no flashcards without material) and the `UiItem` builders.
- **Mapping to storage:** an accepted item is the same `UiItem` → `PartAssembler.ui()` → `UiPart`. Nothing changes in Firestore parts, SSE or `UiPartView`. Assistant messages get a new top-level `outputMode` field, and conversations get `outputMode`.
- **Fallback:** a decode or validate failure, a cap hit, an unclosed or oversize block, or a guard refusal → a `notice` part ("Couldn't show this as a table (the OpenUI block was invalid), so here it is as text.") plus a text part with the source, capped at `MAX_FALLBACK_SOURCE_CHARS`, inside a fence longer than any backtick run in it. When validation passed but a cap was hit, the existing `fallbackText` markdown is used instead, as tools mode does. **No retry loop in v1** (decision D6). The failure is counted in metrics.
- **No raw HTML:** block text is withheld until validated. Valid output renders through React text nodes in the existing cards. Invalid output appears only inside a code fence, which `MarkdownMessage` renders as text. Text outside blocks goes through the existing sanitised markdown path, exactly as in tools mode.
- **Repetition guard:** it is fed only text outside blocks. Block content is bounded by `MAX_BLOCK_BYTES` instead.
- **History:** unchanged. Past `UiPart`s go to the model as `historyText()` stand-ins in every mode.
- **Web search and other tools:** unchanged. Blocks can appear in any step's text, and multi-step still works. The `hasData` and `studyMaterial` guards read the same turn state.

### 3.2 OpenUI mode

- **Prompt:** corgi-written. It keeps OpenUI's syntax rules (positional args, `root = Stack([...])`, strings and escaping) and drops the generated text that conflicts with corgi ("ENTIRE response must be openui-lang", dashboard and edit-mode wording, "forms for input"). It adds the per-prop descriptions and limits from zod (gap: lang-core drops them), and tells the model to write the block *inline* (`root = Stack([Table(...)])`, no references), with prose before and after. Signatures are produced by our own `openUISignature(component)` from the JSON Schema, so they stay in sync with `catalog.ts`.
- **Nullable → optional (gap):** the signature marks nullable fields as optional (`title?`). The decoder maps lang-core's props back to corgi's shape by filling every omitted nullable key with `null` (`fillNulls(schema, props)`) before zod validation. Zod stays strict, and nothing changes for tools mode.
- **Parser:** a pre-scan (byte cap, bracket depth ≤ 24, statements ≤ 32, every referenced identifier defined, no cycles) and then `createParser(librarySchema, 'Stack').parse(source)`. Any `meta.errors`, `unresolved`, `orphaned` or `incomplete` → `syntax` failure. The library schema is built once from our zod schemas with `defineComponent` (props converted nullable→optional only for the parser). Children are mapped `Table→table`, `Chart→chart`, `Diagram→diagram`, `Sequence→sequence`, `Flashcards→flashcards`.
- **Retry/validation loop (gap):** replaced by single-pass validate → fallback, plus metrics (D6 lists a one-shot repair as an alternative).
- **Telemetry (gap):** the env opt-out goes everywhere `npm ci` runs, and a CI check fails if `OPENUI_TELEMETRY_DISABLED` is missing from `ci.yml`, `backend.yml` or the `Dockerfile`. Install locally with `--ignore-scripts`. A blanket `ignore-scripts=true` in `.npmrc` is **not** proposed, because esbuild, protobufjs and @firebase/util have install scripts.

### 3.3 A2UI mode

- **Catalog:** `https://corgi-8732c.web.app/a2ui/catalog/v1.json` (served as a static file, generated from zod at build time). Components: `Column` (root, `children: string[]`) and `Table`, `Chart`, `Diagram`, `Sequence`, `Flashcards`, whose props are exactly corgi's JSON Schemas.
- **Model output:** one fenced block (```` ```a2ui ````) holding a JSON array of A2UI 1.0 messages: `createSurface {surfaceId, catalogId}` then `updateComponents {surfaceId, components:[{id, component, ...props}]}`. Inline components in `createSurface` are also accepted. The exact v1.0 field names are taken from the spec's JSON Schemas at a pinned commit and vendored as test fixtures (Task 6, step 1). **Checked in PR3 against a2ui-project/a2ui @ e5b34f5:** every message carries `"version": "1.0"`; the root component's id must be `root` (the implicit `Surface` has `child: "root"`); bindings are `{"@path"}` and function calls `{"@call"}`; a catalog is a catalog-definition document (`catalogId`, `components`, `$defs.anyComponent`/`anyFunction`), and a component definition may not use top-level `anyOf`/`oneOf`. Nullable corgi props are optional in the catalog and refilled with null before zod.
- **Decoder:** `JSON.parse` behind the byte cap, a zod envelope schema for the accepted subset, exactly one surface, our `catalogId`, at most `MAX_A2UI_MESSAGES` messages and `MAX_A2UI_COMPONENTS` components, root `Column` children resolved by id in order, no unknown component types, and **no data bindings in v1** (any `{"@path": ...}` binding, `{"@call": ...}` function call or template child list → `binding_unsupported`; D4). `updateDataModel` and `deleteSurface` → `unsupported_message`.
- **Rendering:** server-side translation to `UiItem`. `@a2ui/react` is not used (D3): one renderer and no new frontend dependency, and the client keeps trusting only server-validated parts.

### 3.4 Tokens and latency (expected; PR2 and PR3 measure)

| | Tools | OpenUI | A2UI |
|---|---|---|---|
| Input per step, 5 components | 2,448 (measured) | 1,486 for the library prompt (measured). Corgi's prompt adds descriptions and limits: estimate ~2,000–2,300 | estimate ~2,300–2,800 (JSON Schema + envelope rules) |
| Output for the 6×3 table | 185 (measured) | 184 (measured) | estimate ~210–240 (envelope, ids, `component` keys) |
| Round-trips for "table + one sentence" | 2 steps (the render call ends step 1) | 1 step | 1 step |
| Time to first card | after step 1 | when the block closes | when the block closes |

The text modes save a model round-trip per render turn, which is likely the largest latency difference. Tools mode is the only one with self-repair.

## 4. Mode selector

- **Scope (D1, recommended per chat).** No settings store exists, so per-chat reuses the conversation doc and needs no new collection. It also suits comparison: a chat is "an OpenUI chat", and the user can switch mid-chat. Per-user would need a new `users/{uid}` doc and endpoint.
- **Placement (D1, recommended option A):** a small chip under the "corgi" title in the header that opens a popover with three radios and one line of help ("Applies to your next message. Earlier answers keep how they were made."). Option B puts it in the avatar menu (natural for per-user); option C puts pills above the composer (per-message feel, but always visible and noisy on phones).
- **Data model:** `ConversationDoc.outputMode?: OutputMode` and `FirestoreMessage.outputMode?: OutputMode` (assistant messages only). Missing means `tools`.
- **API:** `CreateConversationRequest` and `SendMessageRequest` gain `outputMode?: string`. The server resolves it with `resolveOutputMode(value, enabled)`, stores it on the conversation when it changes, and stamps the assistant message. `ConversationSummary` and `MessageResponse` gain `outputMode`. There is no separate PATCH: the choice is held client-side until the next send, so there is no race between saving and sending.
- **Default:** `tools` for new chats and old chats. The picker is hidden entirely when `VITE_GENUI_OUTPUT_MODES` is empty.
- **Switching mid-chat:** applies to the next turn. Old messages render unchanged, because stored parts don't depend on the mode. Each assistant message made in a non-default mode shows a small badge ("OpenUI Lang" / "A2UI") at the bottom of its balloon (D8). If a mode is later disabled, a chat stored with it resolves to `tools` and the chip shows Tools.

## 5. Security

- **Untrusted output:** model text, block contents and tool or search results are all untrusted. Blocks are withheld until they pass decode, zod and caps.
- **Limits:** `MAX_BLOCK_BYTES` 96 KiB. OpenUI: 32 statements, depth 24, references must resolve and be acyclic before lang-core runs. A2UI: 8 messages, 32 components, one surface, no bindings. After that, the existing per-component zod limits (rows ≤ 200, columns ≤ 12, points ≤ 500, series ≤ 6, nodes ≤ 24, edges ≤ 40, participants ≤ 6, messages ≤ 30, cards ≤ 30, props ≤ 64 KiB) and per-message caps (4 parts, 384 KiB).
- **Sanitisation:** no HTML path is added. Cards render strings as React text. The fallback source sits in a code fence whose length is computed from the longest backtick run. `UiPartView` still re-validates on the client.
- **Prompt injection:** a web page or HN item can tell the model to emit a block. The worst outcome is a catalog component with attacker-chosen text: no links, images, scripts or actions exist in the catalog, so it opens no exfiltration channel. The chart and flashcards provenance guards still apply. The catalog is closed: unknown component names and A2UI bindings are rejected.
- **DoS:** pre-scan before lang-core (issues #2024 and #1980). JSON depth is bounded by the byte cap and the zod envelope. The turn deadline (`AGENT_TURN_DEADLINE_MS`) and the abort path also apply to block buffering.
- **Dependencies:** `@openuidev/lang-core@1.3.1` is MIT, has 0 runtime dependencies (checked: `dependencies: {}`) and is pinned exactly. Its postinstall telemetry, and its opt-in runtime telemetry, are disabled by env everywhere; the final Dockerfile stage's `ENV` also covers the running service. Corgi builds the parser schema itself and never calls `library.prompt()`. The optional `@modelcontextprotocol/sdk` peer is not installed. Renovate/dependabot updates are reviewed by hand because the prompt grammar may change. `npm audit --omit=dev` stays in CI. A2UI adds no package, and the vendored spec fixtures are Apache-2.0 (NOTICE line added).
- **Logs:** metrics lines carry counts, codes and timings only. They never contain message text, block source or props. Langfuse already traces content; `outputMode` is added as trace metadata only.

## 6. Comparing the modes in practice

One structured log line per turn: `console.info(JSON.stringify({event:'genui.turn', mode, steps, inputTokens, outputTokens, reasoningTokens, firstTextMs, firstUiMs, totalMs, blocks, rendered, fallbacks, failureCodes, toolRenderCalls, toolInvalidCalls}))`. Usage comes from `step.end.usage`. It is queryable in Cloud Logging (`jsonPayload.event="genui.turn"`), and `outputMode` also goes on the Langfuse trace metadata. A suggested manual protocol is in plan.html §6.

---

## File structure

| File | Responsibility |
|---|---|
| `backend/src/ui/outputMode.ts` (new) | `OutputMode` type, `OUTPUT_MODES`, `enabledOutputModes(env)`, `resolveOutputMode()` |
| `backend/src/core/renderTools.ts` (modify) | `RenderTool.guidance`, `RenderSession.accept()`, `componentGuides()` |
| `backend/src/core/blockExtractor.ts` (new) | streaming fence state machine |
| `backend/src/core/blockRenderer.ts` (new) | decode → accept → `StreamItem[]` incl. fallback; `fallbackFence()` |
| `backend/src/core/turnMetrics.ts` (new) | per-turn counters and the log line |
| `backend/src/ui/formats/types.ts` (new) | `Decoded`, `DecodeErrorCode`, `OutputFormat` |
| `backend/src/ui/formats/openui.ts` (new) | prompt, pre-scan, lang-core parse, `fillNulls` |
| `backend/src/ui/formats/a2ui.ts` (new) | prompt, catalog JSON, envelope schema, decoder |
| `backend/src/core/AgentLoop.ts` (modify) | per-turn `TurnOptions`, text-mode branch in `runStep`, metrics |
| `backend/src/providers/AIProvider.ts`, `routes/conversations.ts`, `services/firestore.ts`, `models/api.ts`, `app.ts` (modify) | plumbing |
| `backend/src/providers/StubModelAdapter.ts` (modify) | mode-aware `/table`, `/chart`, `/table-broken`, `/table-html`, `/table-unclosed` |
| `frontend/src/outputMode.ts`, `components/OutputModePicker.tsx`, `components/ModeBadge.tsx` (new) | selector and badge |
| `frontend/src/pages/ChatPage.tsx`, `api.ts`, `types.ts`, `components/AssistantParts.tsx`/`MessageList.tsx` (modify) | wiring |
| `e2e/tests/output-modes.spec.ts` (new) | E2E per mode |
| `.github/workflows/*.yml`, `backend/Dockerfile`, `backend/.env.e2e`, `frontend/.env.e2e` (modify) | flags and telemetry opt-out |

## PR breakdown

1. **PR1: selector + plumbing** (Tasks 1–2, 7, metrics part of 4). With flags empty, nothing changes for users. The e2e env enables the picker; modes other than tools resolve to tools until PR2 and PR3.
2. **PR2: OpenUI mode** (Tasks 3–5, 8 OpenUI). e2e env flag `openui`; production flag still empty.
3. **PR3: A2UI mode** (Tasks 6, 8 A2UI). e2e env flag `openui,a2ui`.
4. **PR4: enable in production** (Task 9). Env and flag change only.

---

### Task 1: OutputMode type and resolution

**Files:** Create `backend/src/ui/outputMode.ts`, `backend/src/ui/outputMode.test.ts`

**Interfaces:**
- Produces: `type OutputMode = 'tools' | 'openui' | 'a2ui'`; `const OUTPUT_MODES: readonly OutputMode[]`; `enabledOutputModes(value: string | undefined): OutputMode[]` (always includes `'tools'` first, plus listed `openui`/`a2ui`, ignoring unknown and duplicate entries); `resolveOutputMode(value: unknown, enabled: OutputMode[]): OutputMode`.

- [ ] **Step 1: Write failing tests**
```ts
expect(enabledOutputModes(undefined)).toEqual(['tools'])
expect(enabledOutputModes(' a2ui,openui,bogus,openui')).toEqual(['tools', 'openui', 'a2ui'])
expect(resolveOutputMode('openui', ['tools', 'openui'])).toBe('openui')
expect(resolveOutputMode('a2ui', ['tools', 'openui'])).toBe('tools')
expect(resolveOutputMode(42, ['tools', 'openui', 'a2ui'])).toBe('tools')
expect(resolveOutputMode(undefined, ['tools'])).toBe('tools')
```
- [ ] **Step 2:** `cd backend && npx vitest run src/ui/outputMode.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Re-run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(genui): add output mode type and resolution`.

### Task 2: Persist and pass the mode through the API (backend)

**Files:** Modify `backend/src/services/firestore.ts`, `models/api.ts`, `routes/conversations.ts`, `providers/AIProvider.ts`, `core/AgentLoop.ts`, `app.ts`. Tests: `routes/conversations.test.ts`, `services/firestore.test.ts`, `core/AgentLoop.test.ts`, `app.test.ts`.

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `ConversationDoc.outputMode?: OutputMode`; `FirestoreMessage.outputMode?: OutputMode`; `AssistantMessageData.outputMode?: OutputMode`
  - `db.createConversation(uid, title, outputMode: OutputMode)`; `db.setConversationOutputMode(id, mode)`
  - `CreateConversationRequest.outputMode?: unknown`, `SendMessageRequest.outputMode?: unknown`; `ConversationSummary.outputMode: OutputMode`; `MessageResponse.outputMode?: OutputMode`
  - `interface TurnOptions { outputMode: OutputMode }`; `AIProvider.chatStream(history, newMessage, executeFn, signal?, turn?: TurnOptions)`
  - `ConversationsRouterOptions.outputModes: OutputMode[]` (from `enabledOutputModes(process.env.GENUI_OUTPUT_MODES)`)

- [ ] **Step 1: Write failing tests**
  - routes: `POST / with outputMode "openui" (enabled) stores it on the conversation and passes {outputMode:'openui'} to chatStream`; `POST /:id/messages with a disabled mode passes 'tools' and does not change the stored mode`; `GET / returns outputMode 'tools' for a conversation without the field`; `the stored assistant message carries outputMode`.
  - AgentLoop: `tools mode request is unchanged`. Snapshot the `StepRequest.system` and `tools` names for `chatStream(..., undefined)` and for `{outputMode:'tools'}`; both equal the snapshot from before the change.
- [ ] **Step 2:** `cd backend && npx vitest run src/routes src/core/AgentLoop.test.ts src/services`. Expected: FAIL.
- [ ] **Step 3:** Implement. The router resolves the mode, writes it to the conversation only when it differs, passes `TurnOptions` and adds `outputMode` to `storeAssistantMessage`. `AgentLoop` keeps behaviour for `tools`. For other modes, until Task 4, it also behaves as tools.
- [ ] **Step 4:** Re-run, plus `npm run lint && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(genui): store and pass the chat's output mode`.

### Task 3: BlockExtractor

**Files:** Create `backend/src/core/blockExtractor.ts`, `blockExtractor.test.ts`

**Interfaces:**
- Produces: `type BlockEvent = {type:'text'; text:string} | {type:'block.open'} | {type:'block'; source:string} | {type:'block.failed'; reason:'too_large'|'unclosed'; source:string}`; `class BlockExtractor { constructor(fence: string, maxBytes = MAX_BLOCK_BYTES); push(delta: string): BlockEvent[]; end(): BlockEvent[] }`; `export const MAX_BLOCK_BYTES = 96 * 1024`.
- Rules: the fence opens only at a line start (`^```<tag>\s*$`) and closes on a line that is exactly ```` ``` ````. Other fences (```` ```ts ````) pass through as text. Text is released up to the last newline, or entirely when the held tail cannot start a fence.

- [ ] **Step 1: Write failing tests** (`fence = 'openui-lang'`):
  `passes plain text through unchanged`; `extracts one block between texts` (events `text "Here:\n"`, `block.open`, `block "root = …"`, `text "\nDone."`); `splits the opening fence across deltas` (deltas `` "a\n`" ``, `` "``openui-lang\nroot" ``, `` "\n```\n" ``: no text event contains a backtick); `ignores fences with another tag`; `unclosed block at end → block.failed unclosed with the source`; `block over maxBytes → block.failed too_large, later text still flows`; `two blocks in one reply`.
- [ ] **Step 2:** Run `npx vitest run src/core/blockExtractor.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat(genui): extract fenced UI blocks from streamed text`.

### Task 4: Text-mode rendering in the agent loop (shared), with metrics

**Files:** Create `backend/src/ui/formats/types.ts`, `backend/src/core/blockRenderer.ts` (+ test), `backend/src/core/turnMetrics.ts` (+ test). Modify `renderTools.ts` (+ tests), `AgentLoop.ts` (+ new `AgentLoop.textMode.test.ts`), `prompts/chat.ts` untouched.

**Interfaces:**
- Consumes: Tasks 2 and 3.
- Produces:
  - `type DecodeErrorCode = 'syntax'|'too_large'|'too_deep'|'too_many'|'unresolved'|'unknown_component'|'binding_unsupported'|'unsupported_message'|'empty'|'unclosed'`
  - `type Decoded = {ok:true; items:{component: UiComponent; args: unknown}[]} | {ok:false; code: DecodeErrorCode; errors: string[]}`
  - `interface OutputFormat { mode: 'openui'|'a2ui'; fence: string; label: string; prompt(components: UiComponent[]): string; decode(source: string): Decoded }`
  - `RenderTool.guidance: string` (the existing description text, now shared; `spec.description` equals `guidance`, which keeps tools mode identical)
  - `RenderSession.accept(component: UiComponent, args: unknown, context: RenderContext): RenderOutcome` (`handle()` delegates to it)
  - `componentGuides(components: UiComponent[]): {component: UiComponent; guidance: string; schema: JsonSchema}[]`
  - `renderBlock(source: string, format: OutputFormat, render: RenderSession, context: RenderContext): BlockResult` where `BlockResult = {items: StreamItem[]; rendered: number; failure?: DecodeErrorCode | 'invalid' | 'refused' | 'over_budget'}`
  - `fallbackFence(source: string): string` (capped at `MAX_FALLBACK_SOURCE_CHARS = 2000`; fence length = longest backtick run + 1, at least 3)
  - `class TurnMetrics { constructor(mode: OutputMode, now?: () => number); step(usage?: Usage): void; firstText(): void; firstUi(): void; block(result: BlockResult): void; toolRender(valid: boolean): void; line(): string }`
  - `AgentLoopOptions.formats?: Partial<Record<'openui'|'a2ui', OutputFormat>>`

- [ ] **Step 1: Write failing tests**
  - renderTools: `accept validates like handle`; `spec.description === guidance for every tool`; `componentGuides returns enabled components in catalog order`.
  - blockRenderer, with a fake `OutputFormat` whose `decode` returns fixed results: `valid table → one UiItem`; `decode failure → notice + fenced source`; `invalid props → notice + fenced source, failure 'invalid'`; `chart without data → notice + fenced source, failure 'refused'`; `fallbackFence wraps a source containing three backticks in a four-backtick fence`; `fallbackFence caps at 2000 chars and appends "…"`; `source with <img onerror> appears only inside the fence`.
  - AgentLoop.textMode, with `ScriptedAdapter` and a fake format: `text mode offers no render_* tools and appends format.prompt to the system prompt`; `block between texts streams text, then the UiItem, then text`; `activity row "Building UI…" starts at block.open and ends when the block is handled`; `identical rows in a block do not trip the repetition guard`; `abort mid-block stores fallback` (the stored parts end with a notice and fallback text, status interrupted); `unclosed block at end → fallback`; `MAX_UI_PARTS still applies across tools and blocks`.
  - turnMetrics: `line() contains no message text` (it holds only the keys listed in §6, plus `failureCodes` drawn from `DecodeErrorCode`).
- [ ] **Step 2:** Run `npx vitest run src/core`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement. In `runStep`, when the mode is not `tools`, route `text.delta` through `BlockExtractor`. Feed only `text` events to `RepetitionGuard` and the stream. On `block`, call `renderBlock` and yield its items, adding their fallback text to `state.reply`. Metrics are emitted in `runTurn`'s finally block, in all modes.
- [ ] **Step 4:** Run `npx vitest run && npm run lint && npx tsc --noEmit`. Expected: PASS, including the unchanged tools-mode snapshot from Task 2.
- [ ] **Step 5:** Commit `feat(genui): render validated UI blocks in text output modes`.

### Task 5: OpenUI format

**Files:** Create `backend/src/ui/formats/openui.ts`, `openui.test.ts`, `backend/src/ui/formats/fixtures/openui/*.txt`. Modify `backend/package.json` (`"@openuidev/lang-core": "1.3.1"`), `backend/Dockerfile`, `.github/workflows/ci.yml`, `.github/workflows/backend.yml` (env opt-out), and `app.ts` (register the format). Add `.github/scripts/telemetry-optout.test.mjs`.

**Interfaces:**
- Consumes: Task 4 `OutputFormat`, `componentGuides`.
- Produces: `export const openUIFormat: OutputFormat` (`fence: 'openui-lang'`, `label: 'OpenUI Lang'`); `openUISignature(component: UiComponent): string`; `fillNulls(schema: JsonSchema, value: unknown): unknown`; `preScanOpenUI(source: string): Decoded | undefined` (undefined = passes).

- [ ] **Step 1: Gated spike (no commit).** The owner runs a scratch script with the key from Secret Manager in an env var, never printed. It calls `countTokens` on the new prompt and makes ≤5 `generateContent` calls ("compare rent in 6 cities as a table", "line chart of these numbers: …", "flowchart of a login") to confirm gemini-3.6-flash writes parseable blocks. Record the counts and pass rate in the PR description. If ≥2 of 5 fail to parse, stop and revisit the prompt (D7) before continuing.
- [ ] **Step 2: Write failing tests**
  - `prompt contains the syntax rules, every enabled component signature with descriptions and limits, and none of: "ENTIRE response", "dashboard", "forms"`
  - `openUISignature('table')` contains `title?: string` and `rows: {cells: (string | number | null)[]}[] (1–200)`
  - fixtures: `valid-table.txt` (from REPORT Appendix B) → `{component:'table', args}` and `validateTable(args).ok`; `valid-chart.txt`; `diagram`, `sequence`, `flashcards` each valid; `two-components.txt` → 2 items
  - `fillNulls` sets omitted nullable keys to null, recursively in arrays
  - failures: `syntax-error.txt → syntax`; `unknown-component.txt (Button(...)) → unknown_component`; `depth-25.txt → too_deep` (lang-core never called; spy); `cycle.txt (a = [b]; b = [a]) → unresolved`; `statements-33.txt → too_many`; `html-in-cell.txt → ok, the cell string is kept verbatim`; a 97 KiB source → `too_large`
- [ ] **Step 3:** Run `npx vitest run src/ui/formats`. Expected: FAIL.
- [ ] **Step 4:** Implement. Install with `OPENUI_TELEMETRY_DISABLED=1 DO_NOT_TRACK=1 npm i -E @openuidev/lang-core@1.3.1 --ignore-scripts`. Add the env to CI, deploy and the Dockerfile, and the script test that asserts all three contain `OPENUI_TELEMETRY_DISABLED`.
- [ ] **Step 5:** Run `npx vitest run && npm run lint && npx tsc --noEmit && node --test .github/scripts/telemetry-optout.test.mjs`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(genui): add OpenUI Lang output mode`.

### Task 6: A2UI format

**Files:** Create `backend/src/ui/formats/a2ui.ts`, `a2ui.test.ts`, `backend/src/ui/formats/fixtures/a2ui/*.json` (incl. `spec-v1_0/` copied from a2ui-project/a2ui at a pinned commit, plus a NOTICE). Create `frontend/public/a2ui/catalog/v1.json`, generated by `npm run gen:a2ui-catalog` (a backend script) and checked by a test. Modify `app.ts`.

**Interfaces:**
- Produces: `export const a2uiFormat: OutputFormat` (`fence: 'a2ui'`, `label: 'A2UI'`); `CORGI_A2UI_CATALOG_ID = 'https://corgi-8732c.web.app/a2ui/catalog/v1.json'`; `a2uiCatalog(components: UiComponent[]): object` (JSON Schema with `$id` = catalog id); `a2uiEnvelope` zod schema for the accepted subset.

- [ ] **Step 1: Gated spike** as in Task 5. Also confirm the v1.0 message field names against the vendored spec schemas, and adjust `a2uiEnvelope` names to match before writing tests.
- [ ] **Step 2: Write failing tests**
  - `the spec's own example createSurface + updateComponents fixture parses with a2uiEnvelope`
  - `valid table surface → table item, with props passed through unchanged`; the same for chart, diagram, sequence and flashcards; `root Column with two children keeps order`
  - `checked-in catalog file equals a2uiCatalog(all)` (one source of truth)
  - failures: `invalid JSON → syntax`; `catalogId not ours → unknown_component`; `component "Button" → unknown_component`; `{"path":"/rows"} in props → binding_unsupported`; `updateDataModel → unsupported_message`; `two surfaces → too_many`; `33 components → too_many`; `child id missing → unresolved`; `html in cell → ok, kept verbatim`; `97 KiB → too_large`
  - `prompt lists the catalog id, the message order, one example, and each component's guidance`
- [ ] **Step 3:** Run. Expected: FAIL.
- [ ] **Step 4:** Implement.
- [ ] **Step 5:** Run backend and frontend tests, lint and typecheck. Expected: PASS.
- [ ] **Step 6:** Commit `feat(genui): add A2UI 1.0 output mode`.

### Task 7: Frontend selector and badge

**Files:** Create `frontend/src/outputMode.ts` (+ test), `components/OutputModePicker.tsx` (+ test), `components/ModeBadge.tsx`. Modify `types.ts`, `api.ts` (+ test), `pages/ChatPage.tsx` (+ test), `components/AssistantParts.tsx` or `MessageList.tsx` (+ test), `frontend/.env.e2e`.

**Interfaces:**
- Consumes: the API fields from Task 2.
- Produces: `type OutputMode = 'tools'|'openui'|'a2ui'`; `availableOutputModes(): OutputMode[]` (reads `import.meta.env.VITE_GENUI_OUTPUT_MODES`, always `tools` first); `OUTPUT_MODE_LABEL: Record<OutputMode,string>` = `{tools:'Tools', openui:'OpenUI Lang', a2ui:'A2UI'}`; `<OutputModePicker value onChange modes disabled />`; `<ModeBadge mode />` (renders nothing for `tools`/undefined); `api.createConversation(message, outputMode)`, `api.sendMessage(id, message, outputMode)`.

- [ ] **Step 1: Write failing tests**
  - `picker is not rendered when only tools is available`
  - `chip shows the current label, opens a dialog with three radios, selecting OpenUI calls onChange('openui') and closes`; the help text is exactly "Applies to your next message. Earlier answers keep how they were made."
  - ChatPage: `new chat starts on Tools`; `loading a conversation with outputMode a2ui shows A2UI`; `send passes the selected mode`; `New chat resets to Tools`
  - `assistant balloon shows the badge "OpenUI Lang" for outputMode openui and none for tools`
- [ ] **Step 2:** Run `cd frontend && npx vitest run`. Expected: FAIL.
- [ ] **Step 3:** Implement, matching the to-be screenshots (option A). Use the chip under the title, a popover with `role="dialog"` and `aria-label="Output mode"`, and radios with `role="radio"`. The badge goes at the end of the balloon.
- [ ] **Step 4:** Run `npx vitest run && npm run lint && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(genui): output mode picker and badge`.

### Task 8: Stub and E2E per mode

**Files:** Modify `backend/src/providers/StubModelAdapter.ts` (+ test), `backend/.env.e2e` (`GENUI_OUTPUT_MODES=openui,a2ui`), `frontend/.env.e2e` (`VITE_GENUI_OUTPUT_MODES=openui,a2ui`). Create `e2e/tests/output-modes.spec.ts`.

**Interfaces:**
- Stub detects the mode from `req.system` (contains ```` ```openui-lang ```` or ```` ```a2ui ````). For `/table`, it emits "Here are the rents.\n" + a block from the REPORT fixtures + "\nTokyo is the most expensive." in the mode's format. It adds `/table-broken` (invalid block), `/table-html` (a cell `<img src=x onerror=alert(1)>`) and `/table-unclosed`.

- [ ] **Step 1: Write failing E2E tests** (for `mode` in OpenUI Lang and A2UI):
  - `renders the same table as tools mode, between the texts, with the badge, and keeps it after reload`. Same assertions as `tables.spec.ts` (7 rows, `152,000` right-aligned, `4.5%`), plus `getByText(label)` inside the balloon.
  - `broken block shows the notice and the source as code, no table-card`
  - `html in a cell renders as text`: `expect(page.locator('img[src="x"]')).toHaveCount(0)` and the cell text is visible
  - `mode persists per chat`: pick OpenUI, send, open a new chat (Tools), reopen the first chat from history (OpenUI)
  - `tools mode unchanged`: the existing specs still pass untouched
- [ ] **Step 2:** Run `cd e2e && npx playwright test --project=dev tests/output-modes.spec.ts`. Expected: FAIL. Locally this needs SDKMAN Java, an unsandboxed run, and no orphaned firestore emulator.
- [ ] **Step 3:** Implement the stub branches.
- [ ] **Step 4:** Run the full `--project=dev` suite. Expected: all PASS.
- [ ] **Step 5:** Commit `test(e2e): cover OpenUI and A2UI output modes`.

### Task 9: Enable in production (PR4)

**Files:** Modify `.github/workflows/backend.yml` (append `;GENUI_OUTPUT_MODES=openui,a2ui`) and `.github/workflows/frontend.yml` (Build env `VITE_GENUI_OUTPUT_MODES: openui,a2ui`). **Found in PR4:** `backend.yml` only deployed on `backend/**`, so a workflow-only change would never deploy the backend flag while the frontend (which triggers on its own workflow file) would ship the picker. PR4 adds `.github/workflows/backend.yml` to its own `paths`, as `frontend.yml` already does, and `.github/scripts/output-modes-config.test.mjs` pins the flag values, their match with the e2e env, and both triggers.

- [ ] **Step 1:** Open the PR. CI green.
- [ ] **Step 2:** After merge, watch both deploy runs (`gh run watch`) until they succeed. "Push" means deploy confirmed.
- [ ] **Step 3: Post-deploy verification** (the owner, in the live app): `/health` returns ok; Tools is the default in a new chat; ask the same table and chart questions in each mode; each shows the card, a badge in the non-default modes, and survives a reload. Cloud Logging has `jsonPayload.event="genui.turn"` lines with the right `mode` and no content.
- [ ] **Step 4: Rollback:** revert PR4, which empties both flags. Stored messages keep rendering, because parts don't depend on the mode. Chats stored as openui or a2ui resolve to tools. For a code-level problem in PR2 or PR3, revert that PR; tools mode does not depend on it.

---

## Decisions that need the user's approval (recommended first)

- **D1 Selector scope and placement.** (A) Per-chat chip under the title ✅. (B) Per-user, in the avatar menu (needs a new users doc and endpoint). (C) Composer pills (always visible; crowded on phones).
- **D2 OpenUI parser.** (a) `@openuidev/lang-core` 1.3.1 at runtime, pinned, behind a pre-scan ✅ (the real parser makes the comparison fair). (b) Our own subset parser, with lang-core as a dev-only conformance oracle (no third-party runtime code; drifts from upstream). (c) Our own parser only.
- **D3 A2UI rendering.** (a) Server translates to existing UiItems ✅. (b) `@a2ui/react` with a custom catalog on the client (more "real A2UI", but a second renderer, a new dependency, and the client parses untrusted messages).
- **D4 A2UI data binding.** (a) Literals only in v1 ✅. (b) Resolve `{path}` against an inline data model in the same block.
- **D5 Fallback content.** (a) Notice + capped source as code ✅ (lets you see what the model wrote). (b) Notice only. (c) Notice + best-effort markdown when the props parsed but failed zod.
- **D6 Repair loop for text modes.** (a) None; count failures ✅. (b) One non-streamed repair call with the errors (adds latency; closer to tools mode).
- **D7 Prompt source.** (a) Corgi-built prompts from zod for both modes ✅. (b) `library.prompt()` with `preamble`/`additionalRules` (keeps the conflicting lines).
- **D8 Mode badge.** (a) On non-default modes only ✅. (b) Always. (c) Never.
- **D9 A2UI block wrapper.** (a) A fenced ```` ```a2ui ```` JSON array, sharing the extractor ✅. (b) The A2UI SDK's tag form, which would need a second extractor.
- **D10 Where comparison metrics live.** (a) Cloud Logging line + Langfuse metadata ✅. (b) Also on each message doc (lets the app show stats; adds stored fields).
- **D11 Production enablement.** (a) Enable both modes for the owner after PR3 (PR4) ✅. (b) Leave them e2e-only until the spike results are reviewed.
