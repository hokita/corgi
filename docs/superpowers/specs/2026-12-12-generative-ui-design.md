# Generative UI and interleaved assistant output — design

Date: 2026-12-12 (revised 2026-12-13 for vendor neutrality, see
`2026-12-13-generative-ui-vendor-neutral-review.md`)
Status: proposal (design only, no code changed)
Branch: `docs/genui-design` (based on `origin/main` @ `1dc11af`)

## Goal

One assistant turn renders as an **ordered sequence of typed parts**, as needed:

```
research / sources  →  thinking summary  →  reply text  →  table / chart  →  more reply text  →  suggestions
```

Like ChatGPT: the model can think, call tools, write some prose, drop in a table, keep
writing, and the UI shows each piece in the order it was produced. Today a turn is one
markdown string.

**Vendor neutrality.** corgi uses Gemini today, but the streaming protocol, the part
model, the agent loop, the UI component catalog and persistence must not be shaped around
Gemini. The design is split into a **provider-neutral core** (sections 4–9) and a
**model adapter** per provider. Everything Gemini-specific (thought signatures,
`thinkingConfig`, grounding metadata, `functionCall` / `functionResponse` parts,
`finishReason` values, model ids, SDK fields) lives only in the **Gemini adapter**
(section 12). Swapping or adding a provider means writing an adapter, not changing the
protocol, the stored schema, the frontend or the catalog.

Scope of this document: the streaming protocol, the agent loop, the model adapter
contract, the UI component catalog, persistence, and a migration in small steps.
**Excluded:** an implementation plan with tasks (written after this is approved), any
visual redesign of the chat beyond the new part renderers, user-editable or interactive
widgets (forms, buttons that call back into the agent), image generation, file upload,
and building a second provider adapter (section 13 only checks that the contract would
fit one).

---

## 1. Current state (verified on `origin/main`)

### 1.1 Files that matter

| Area | File |
|---|---|
| Streaming routes, SSE writer, persistence on success | `backend/src/routes/conversations.ts` |
| SSE event type, REST message type | `backend/src/models/api.ts` |
| Provider interface (`StreamItem = string \| suggestions`) | `backend/src/providers/AIProvider.ts` |
| Gemini client, tool round trip, suggestions call | `backend/src/providers/GeminiProvider.ts` |
| Model ids | `backend/src/config/gemini.ts` |
| Function declarations + executors | `backend/src/tools/registry.ts` |
| System prompt | `backend/src/prompts/chat.ts` |
| Suggestion prompt (reads `content` of the last 6 messages) | `backend/src/prompts/suggestions.ts` |
| Firestore access | `backend/src/services/firestore.ts` |
| Langfuse spans (records `thoughtsTokenCount`) | `backend/src/config/langfuse.ts` |
| e2e stub provider | `backend/src/providers/StubAIProvider.ts`, `backend/src/index.e2e.ts` |
| Firestore rules / indexes | `firestore.rules`, `firestore.indexes.json` |
| Frontend SSE parser | `frontend/src/api.ts` (`streamRequest`) |
| Frontend stream state | `frontend/src/hooks/useChatStream.ts` |
| Message type | `frontend/src/types.ts` |
| Rendering | `frontend/src/components/MessageList.tsx`, `MarkdownMessage.tsx`, `ThinkingProgress.tsx`, `SuggestionButtons.tsx` |
| Prior write-ups | `docs/thought-signature-explainer.html`, `docs/agentic-loop-explainer.html` |

Tests that pin today's contracts:

- `backend/src/providers/GeminiProvider.test.ts` (39 cases): thought parts never streamed,
  follow-up only after a tool call with no text, truncation and repetition notices,
  suggestions via flash-lite, googleSearch tool toggle, functionResponse-only follow-up turn.
- `backend/src/routes/conversations.test.ts`: SSE `meta`/`chunk`/`progress`/`suggestions`/`done`
  sequence, Firestore `addMessage(id, 'assistant', fullText, suggestions)`.
- `backend/src/routes/conversations.tracing.test.ts`, `GeminiProvider.tracing.test.ts`: span names and outputs.
- `frontend/src/api.test.ts`: `data:` line parsing, `onError` when stream ends without `done`.
- `frontend/src/components/MessageList.test.tsx`: markdown balloon, thinking step only while
  content is empty, `data-testid="message-balloon-assistant"`.
- `frontend/src/pages/ChatPage.test.tsx`: abandoned streams, post-stream refetch races.
- `e2e/tests/chat.spec.ts`, `e2e/tests/history.spec.ts`: balloon text equals
  `"This is a stub reply."` live and after reload.

### 1.2 The user's description, checked point by point

| Claim | Verdict | What the code actually does |
|---|---|---|
| Single-pass Gemini stream over SSE | **Partly wrong** | Up to **two** chat calls per turn (primary `chat.sendMessageStream` + optional follow-up `model.generateContentStream`), then a **separate** `gemini-2.5-flash-lite` call for suggestions (JSON schema, 5 s timeout). New conversations also make a title call *before* the SSE starts. |
| Events meta/progress/chunk/suggestions/done/error | Correct | Only `data:` lines, no `event:` or `id:` fields. A fixed `progress: "Analyzing your message..."` is sent first; tools send their own progress strings. `error` always says `"Internal server error"`. Errors before headers are sent return JSON 500. |
| Gemini thought parts are discarded | Correct, with a nuance | No `thinkingConfig` is set, so `includeThoughts` is off and the API should not return thought summaries at all; the `thought` filter in `visibleText()` is defensive. Thinking itself is on (model default). **Thought signatures are not discarded**: raw parts of pass 1 are kept in `rawModelParts` and replayed in the follow-up (the fix in `docs/thought-signature-explainer.html`). |
| Tool follow-up only when the first pass produced no text | Correct, and worse than it sounds | (a) If pass 1 wrote text *and* called a tool, the tool still runs but its result is **thrown away** (e.g. `get_english_mistakes` after a preamble). (b) The follow-up stream has no `onFunctionCall` hook, so tool calls in pass 2 are **silently dropped** — at most one tool round per turn. (c) Tools run sequentially, awaited inside the stream loop. |
| Frontend renders markdown only | Mostly correct | `react-markdown` + `remark-gfm` (tables work) **+ `rehype-raw`, with no sanitizer** — raw HTML from the model is rendered. Plus `ThinkingProgress` (latest progress string, only while content is empty), copy button, `SuggestionButtons`. |
| Messages persisted as plain text in Firestore | Correct | `conversations/{id}/messages/{auto}` = `{ role, content, createdAt, suggestions? }`. User message is written before streaming; the assistant message only after a fully successful stream — on error the user message is left without a reply. Tool calls, tool results and grounding data are not stored. |

Additional facts the description does not mention:

- **SDK is the retired `@google/generative-ai` 0.24.x.** Support (including bug fixes)
  ended 2025-08-31; the replacement is `@google/genai`. The code already needs
  `as unknown as Tool` / `ToolConfig` casts for `googleSearch` and
  `includeServerSideToolInvocations` because the old SDK has no types for them.
- **Google Search grounding is on in production** (`createApp` passes `googleSearch: true`,
  with `includeServerSideToolInvocations`). `groundingMetadata` (queries, source URLs,
  `searchEntryPoint`) is ignored — sources are never shown.
- **History replay is text only** (`toGeminiHistory`): later turns can't see earlier tool
  results or the structure of earlier answers.
- **No cancellation.** The client never aborts `fetch`; the server does not watch for the
  client disconnecting, so Gemini keeps generating (and billing) after the user leaves.
- **Firestore rules deny all client access** (`allow read, write: if false`). Everything
  goes through the Admin SDK in the backend, so a schema change needs no rules change.
- **Other readers of messages:** `GET /:id/messages` → `ChatPage` / refetch in
  `useChatStream`; `buildSuggestionPrompt` (uses `content`); `conversations.lastMessage`
  (written from the full text; the drawer does not display it today); copy button
  (copies `content`); Langfuse traces. There is no export feature.
- `GEMINI_CHAT_MODEL = 'gemini-3.5-flash'`. Current Gemini docs are inconsistent about it:
  Vertex lists it GA (2026-05-19); the latest Gemini API "what's new" page says it is
  deprecated and forwarded to a newer Flash. **Verify before building** (see Open questions).

**Where Gemini leaks out of the provider today** (the neutral core removes these):

- `backend/src/tools/registry.ts` builds tool declarations with `SchemaType` /
  `FunctionDeclaration` from `@google/generative-ai`, so the tool registry is typed by
  the Gemini SDK.
- Suggestions are generated *inside* `GeminiProvider` (Gemini `responseSchema` call) and
  yielded through the chat stream; the route cannot reuse them with another provider.
- `backend/src/config/langfuse.ts` exports `GeminiUsageMetadata` / `toUsageDetails`
  (Gemini usage field names); span names are `gemini-chat`, `gemini-chat-followup`,
  `gemini-suggestions`.
- `backend/src/app.ts` constructs `GeminiProvider` / `GeminiTitleGenerator` from
  `GEMINI_API_KEY` directly. This is the composition root, so it is the right place for
  it; it just should be the *only* place outside the adapter.
- The frontend has no Gemini references. `AIProvider` / `StubAIProvider` are neutral but
  too thin (string stream) for parts.

### 1.3 What a turn looks like today

```
┌──────────────────────────────────────────┐
│ Analyzing your message...                │  ← progress (one line, replaced)
└──────────────────────────────────────────┘
┌──────────────────────────────────────────┐
│ markdown text, streamed as `chunk`s ...  │  ← one balloon, one string
│ | a | b |   (GFM table, if the model     │
│ |---|---|    happened to write one)      │
└──────────────────────────────────────────┘
 [ Suggestion 1 ] [ Suggestion 2 ]
```

---

## 2. Current external facts (checked 2026-12-12 / 2026-12-13)

Summarised from current docs; links at the end. Items marked *verify* had conflicting sources.

**What the major model APIs have in common** (the neutral core is built on this, not on
any one API)

| Concept | Gemini `generateContent` | Anthropic Messages | OpenAI Responses |
|---|---|---|---|
| Ordered output items | `parts[]` | content blocks | output items |
| Text then tool calls in one response | yes | yes (`text` then `tool_use`) | yes (`message` then `function_call`) |
| A response with tool calls ends the step | yes | yes (`stop_reason: tool_use`) | yes |
| Parallel tool calls | yes | yes | yes |
| Tool-call id | `functionCall.id` (may be absent) | `tool_use.id` | `call_id` |
| Tool input schema | JSON Schema (`parametersJsonSchema`) | JSON Schema (`input_schema`) | JSON Schema (`parameters`; `strict` mode restricts the schema) |
| Error result back to the model | `functionResponse` | `tool_result` (`is_error`) | `function_call_output` |
| Reasoning shown to users | thought summaries (`includeThoughts`) | summarized thinking blocks | reasoning summaries |
| Opaque data to replay within a turn | thought signatures | thinking-block `signature` | `reasoning.encrypted_content` (stateless) |
| Built-in web search | Google Search grounding | web search server tool | web search tool |
| Citations | `groundingMetadata` per candidate | `citations` on text blocks | `url_citation` annotations on text |
| Stop reasons | `finishReason` (`STOP`, `MAX_TOKENS`, `SAFETY`, ...) | `stop_reason` (`end_turn`, `tool_use`, `max_tokens`, `refusal`, `pause_turn`, ...) | `status` / `incomplete_details` |

Consequences for the design: (1) "render tools" work on all three, (2) every provider has
*some* opaque per-turn replay data, so the core needs an adapter-owned slot for it, not a
Gemini-shaped one, (3) citations arrive in different places (per step vs. per text span),
so the core collects them as a flat list, (4) stop reasons need a neutral enum.

**Gemini specifics** (used by the Gemini adapter, section 12)

- `thinkingConfig.includeThoughts: true` returns **thought summaries** as parts with
  `thought: true`. These are summaries, not raw chain-of-thought; raw reasoning is not
  exposed. `includeThoughts: false` hides them while thinking still runs.
- Gemini 3+ uses `thinkingLevel` (2.5 uses `thinkingBudget`; setting both is an error).
  Thinking cannot be turned off for Gemini 3+. 3.5 Flash default level: medium.
- **Thought signatures**: opaque, encrypted. Mandatory for Gemini 3 function calling —
  missing signatures in the *current turn* give HTTP 400. Sequential calls each carry one;
  parallel calls put it on the first call. In streaming, a signature can arrive in a part
  with empty text, so all parts must be collected until `finishReason`.
  *Verify:* that signatures from earlier, completed turns are not validated (our design
  relies on not having to persist them).
- Built-in tools (Google Search) and custom functions can be combined in one request with
  `toolConfig.includeServerSideToolInvocations`; the response then carries `toolCall` /
  `toolResponse` parts for server-side tools, which must be sent back unchanged in the
  next request of the same turn.
- Structured output (`responseJsonSchema`) can be combined with tools (preview on
  Gemini 3), but forum reports say `groundingMetadata` comes back empty in that mode, and
  it forces the *whole* response to be JSON — not suited for interleaved prose. (OpenAI
  reports the same effect: structured output can return empty citation annotations.)
- **Interactions API** is Google's newer recommended API (generateContent stays
  supported): server-side state (`previous_interaction_id`, `store` default on), SSE
  streamed as `step.start` / `step.delta` / `step.stop`, thought summaries as `thought`
  steps when `thinking_summaries` is enabled, streamed function-call arguments.
- `@google/generative-ai` is retired; `@google/genai` is the supported JS SDK.

**Prior art for typed parts**

- **Vercel AI SDK `UIMessage.parts`** (v5+; current is v7): `text`, `reasoning`,
  `tool-{name}` (states: input-streaming → input-available → output-available /
  output-error), `source-url`, `file`, `data-{name}` (custom typed data, with an `id` so
  later chunks can replace it). SSE "UI message stream" protocol with start/delta/end
  per part and a version header. Provider-neutral by design (one adapter per provider).
- **OpenAI Responses API**: a response is a list of *output items* (`message`,
  `reasoning`, `function_call`, ...). Stream events: `response.output_item.added` →
  per-item deltas (e.g. `reasoning_summary_text.delta`, `output_text.delta`) →
  `response.output_item.done`, each with `output_index` and `sequence_number`. Only
  reasoning *summaries* are shown to users.
- **Google A2UI**: declarative JSON (flat component list with id references) streamed as
  JSON Lines; the client renders it with its *own* component catalog, never executes
  agent code. Version is v0.9 or 1.0 depending on the source (*verify*). Good model for
  "whitelist catalog", too large to adopt for a table and two charts.

Common pattern across all three: **ordered items with stable ids, start/delta/end
events, a fixed catalog of types, and summaries (never raw reasoning) for thinking.**

---

## 3. Approaches

### A. Own typed-parts protocol and agent loop with a provider-neutral core (recommended)

Keep Express + SSE + our React components. Replace the string stream with a small,
versioned parts protocol modelled on the AI SDK / Responses API. Write our own
multi-step loop in a provider-neutral core that talks to the model only through a
`ModelAdapter` (section 6.2). The first and only adapter built is Gemini on
`@google/genai` `generateContent` (section 12). UI components are emitted as
provider-neutral **render requests** (section 3, sub-decision).

- \+ Smallest new surface; keeps the existing tests' style, Langfuse spans, repetition
  guard, suggestion call, a stub for e2e.
- \+ Full control over what is stored and shown (thinking summaries, tool visibility).
- \+ Stateless model API: no conversation data kept at the provider beyond the request.
- \+ Protocol, stored schema, catalog and frontend do not depend on the provider; a second
  provider is one adapter.
- − We write and maintain the loop, the adapter contract, the part reducer, and the
  protocol (~a few hundred lines each side).

### B. Adopt the Vercel AI SDK (`ai` + `@ai-sdk/google` + `@ai-sdk/react` `useChat`)

Backend: `streamText` with tools and `stopWhen: stepCountIs(n)`, pipe the UI message
stream to Express. Frontend: `useChat`, render `message.parts`.

- \+ Parts model, loop, tool states, reasoning parts and data parts out of the box.
- \+ Provider-neutral already: switching providers is an `@ai-sdk/*` package swap. This
  goal is the strongest argument for B.
- − Replaces `useChatStream` and its carefully tested abandon/refetch race handling.
- − Provider-specific features (Gemini signature handling, server-side tool invocation
  circulation, grounding `searchEntryPoint`) depend on the provider adapter keeping up;
  this is exactly where corgi already had a 400 bug.
- − Large dependency on both sides; the parts schema it persists is its own (tied to SDK major versions).

### C. Gemini Interactions API

Use Google's step-based stream directly and map steps to parts; keep history server-side
via `previous_interaction_id`.

- \+ Steps (`thought`, function call, text) already ordered and typed; less history plumbing.
- − Conversation state stored at Google by default (privacy / retention question).
- − Newer API, migrates the provider *and* changes the state model at once; ties the UI
  protocol to one vendor's step format, which conflicts with the neutrality goal. Under A
  it could still become a *Gemini adapter* implementation later without touching the core.

**Recommendation: A**, with the part shapes deliberately close to AI SDK `UIMessage`
parts so B stays possible later. C is worth revisiting (as an adapter) if Google
deprecates `generateContent` for new models.

### How the model emits a UI component (sub-decision)

The core defines one neutral contract, the **render request**:
`{ component: 'table' | 'chart', args: unknown, callId: string }`. It does not care how
the model produced it. The core validates `args` against the catalog (section 7), emits a
`ui` part or returns errors to the model, and keeps the ordering.

| Option | How | Verdict |
|---|---|---|
| **Render tools** (`render_table`, `render_chart`) | Declared to the model as ordinary tools with a JSON schema (each adapter translates to its provider's tool format). The model calls them mid-turn; the adapter reports a `tool_call` step event; the core turns it into a render request; the tool result back to the model is `{ ok: true, id }` or `{ ok: false, errors }` so it can fix and retry once. | **Recommended.** Supported by Gemini, Anthropic and OpenAI tool calling; ordered naturally between text parts; validated before anything reaches the client; schema shown to the model. Costs one extra model step per step that contains render calls (on all three APIs a response with tool calls ends the step). |
| Structured output (JSON schema for the whole response) | Whole response is a JSON document of parts. | No streaming prose, breaks citations (reported for Gemini and OpenAI), forces JSON for every turn. |
| Fenced JSON in markdown (` ```corgi-chart {...}``` `) | Parse code fences on the server when a text part closes. | Zero extra calls, but no schema enforcement at generation time, partial JSON while streaming, and fragile ordering. Kept as a **fallback emitter of the same render request** for adapters whose model has no tool support (`capabilities.tools === false`) and as a reader if a model writes one anyway. Not used with Gemini. |

---

## 4. Part model (provider-neutral)

### 4.1 Types

```ts
type PartBase = { id: string; index: number }

type Part =
  | PartBase & { type: 'text'; text: string }
  | PartBase & { type: 'reasoning'; summary: string; durationMs?: number }
  | PartBase & { type: 'activity'; tool: string; label: string;
                 status: 'running' | 'done' | 'error'; durationMs?: number }
  | PartBase & { type: 'sources'; queries?: string[];
                 sources: { title: string; url: string }[] }
  | PartBase & { type: 'ui'; component: 'table' | 'bar_chart' | 'line_chart';
                 version: 1; props: unknown; fallbackText: string }
  | PartBase & { type: 'notice'; kind: 'truncated' | 'repetition' | 'interrupted' | 'error';
                 text: string }

interface AssistantMessage {
  schemaVersion: 2
  role: 'assistant'
  parts: Part[]
  content: string
  suggestions?: string[]
  status: 'complete' | 'interrupted' | 'error'
  createdAt: string
}
```

Neutral definitions (no field depends on a provider):

- `text`: user-visible reply prose (markdown), from any model.
- `reasoning`: a **provider-supplied summary** of the model's thinking, optional per
  provider. `summary` may be empty when the provider reports that it reasoned but gives
  no summary text (e.g. redacted or summary-less reasoning); the UI then shows only
  "Thought for Ns" with no expander. `durationMs` is measured by the core (first to last
  reasoning event) and is optional. A provider with no reasoning output produces no
  `reasoning` part. Raw chain-of-thought is never requested, accepted or stored.
- `activity`: one unit of work the agent did on the user's behalf: a corgi tool call
  (`get_english_mistakes`, briefings) **or** a provider built-in tool (web search).
  `tool` is a **corgi tool id** from the neutral tool registry (section 6.3), never a
  provider name: provider web search is always `web_search`. `label` comes from the
  registry / the tool's progress text.
- `sources`: deduplicated citations (title + URL) collected from **any** source: a
  provider's built-in search (Gemini grounding, Anthropic/OpenAI citations) or a corgi
  tool that returns URLs. `queries` is optional (not every provider reports the search
  queries). No HTML, no provider widget data (see open question 5).
- `ui`: a validated catalog component (section 7); `props` is corgi's component schema,
  not a provider tool-argument format.
- `notice`: a corgi-generated status line (truncation, repetition guard, interruption,
  error); the adapter's stop reason is mapped to a neutral value first (6.2).

Rules:

- `id` = `p0`, `p1`, ... unique within the message; `index` = position, assigned by the
  server in emission order and never reordered. The array order *is* the render order.
- `content` stays: the concatenation of `text` parts (plus each `ui.fallbackText`). It
  keeps copy, `lastMessage`, the suggestion prompt and old clients working.
- `suggestions` stay a message field, not a part: they always render last and are
  produced after the stream.
- `activity` replaces the current single `progress` line. Tools declare a visibility in
  the registry: `save_english_mistake` is **hidden** (the prompt says not to mention
  corrections); `get_english_mistakes`, briefings and `web_search` are **compact**.
- Nothing provider-specific is ever a part field: no signatures, no raw provider parts,
  no provider finish reasons, no provider HTML.

### 4.2 Stream protocol v2 (SSE)

Client opts in with `POST ... { message, protocol: 2 }`. Server answers v1 (today's
events) when `protocol` is absent, so the separately deployed frontend and backend can be
rolled out in any order. Each event is one `data:` line, plus an `id:` line with a
per-stream sequence number (useful for debugging; not used for resume, see 4.4).

| Event | Payload | Meaning |
|---|---|---|
| `meta` | `{ v: 2, conversationId, title }` | as today (new conversations) |
| `message.start` | `{ messageId }` | assistant message doc id reserved |
| `part.start` | `{ index, part }` | new part; `part` has `id`, `type` and any fields known so far |
| `part.delta` | `{ index, delta: { text } }` | append to `text` / `summary` (text and reasoning only) |
| `part.end` | `{ index, part }` | **complete** part; client replaces its copy (authoritative) |
| `suggestions` | `{ items }` | as today |
| `message.end` | `{ status, reason? }` | persisted; stream closes after this |
| `error` | `{ message }` | as today; preceded by a `notice` part if text was already shown |

`message.end.reason` is a neutral enum, never a provider value:
`'max_tokens' | 'step_limit' | 'deadline' | 'cancelled' | 'content_filter' | 'error'`,
absent on a normal finish. Provider stop reasons are mapped by the adapter (6.2) and the
raw value goes to Langfuse only.

`ui` and `sources` parts are only sent as complete `part.start` + `part.end` (no deltas).
`activity` gets `part.start` (running) and `part.end` (done/error + duration).

Example stream for *"Compare Tokyo and Osaka rent over 5 years, with a chart"*:

```
data: {"type":"message.start","messageId":"m_8f2"}
data: {"type":"part.start","index":0,"part":{"id":"p0","type":"reasoning","summary":""}}
data: {"type":"part.delta","index":0,"delta":{"text":"**Planning the comparison** I'll look up recent rent indices..."}}
data: {"type":"part.end","index":0,"part":{"id":"p0","index":0,"type":"reasoning","summary":"**Planning the comparison** ...","durationMs":3400}}
data: {"type":"part.start","index":1,"part":{"id":"p1","type":"activity","tool":"web_search","label":"Searching the web","status":"running"}}
data: {"type":"part.end","index":1,"part":{"id":"p1","index":1,"type":"activity","tool":"web_search","label":"Searched 3 queries","status":"done","durationMs":2100}}
data: {"type":"part.start","index":2,"part":{"id":"p2","index":2,"type":"sources","queries":["Tokyo rent index 2021-2026"],"sources":[{"title":"...","url":"https://..."}]}}
data: {"type":"part.end","index":2,"part":{"id":"p2","index":2,"type":"sources","queries":["..."],"sources":[{"title":"...","url":"https://..."}]}}
data: {"type":"part.start","index":3,"part":{"id":"p3","type":"text","text":""}}
data: {"type":"part.delta","index":3,"delta":{"text":"Rents in both cities rose, but Tokyo"}}
data: {"type":"part.end","index":3,"part":{"id":"p3","index":3,"type":"text","text":"Rents in both cities rose, but Tokyo ..."}}
data: {"type":"part.start","index":4,"part":{"id":"p4","index":4,"type":"ui","component":"line_chart","version":1,"props":{...},"fallbackText":"| Year | Tokyo | Osaka |..."}}
data: {"type":"part.end","index":4,"part":{...same...}}
data: {"type":"part.start","index":5,"part":{"id":"p5","type":"text","text":""}}
data: {"type":"part.delta","index":5,"delta":{"text":"The gap widened after 2023 ..."}}
data: {"type":"part.end","index":5,"part":{"id":"p5","index":5,"type":"text","text":"..."}}
data: {"type":"suggestions","items":["Add Nagoya","Show as a table"]}
data: {"type":"message.end","status":"complete"}
```

### 4.3 Step events → parts (core)

Adapters do not emit protocol parts. They emit neutral **step events** (6.2) and the core
maps them to parts. The core holds one "open" part at a time:

| Step event (from any adapter) | Core action |
|---|---|
| `reasoning.delta` | open/append `reasoning`; start timer at the first one |
| `text.delta` | close open reasoning (set `durationMs`), open/append `text` |
| `tool_call` for a render tool | close open part; validate (section 7); emit `ui` or queue an error result for the model |
| `tool_call` for another corgi tool | close open part; emit `activity` running (unless hidden); execute; `part.end` done/error |
| `builtin_tool` `start` / `end` (e.g. `web_search`) | `activity` running / done for that tool id |
| `citations` | accumulate per step, dedupe by URL; emit one `sources` part (placement: open question 6) |
| `step.end` with `reason: 'max_tokens'` | `notice` `truncated` |
| repetition guard trips (core, on text) | `notice` `repetition` (replaces the inline `*⚠️ ...*` text notices) |

How a provider's native stream becomes these events is adapter detail; the Gemini
mapping is in 12.3.

### 4.4 Cancellation and resume

- Client: `AbortController` on the fetch (new "Stop" button replaces Send while streaming;
  `abandon()` in `useChatStream` also aborts instead of only bumping `generation`).
- Server: `req.on('close')` → abort the turn's `AbortSignal`, which the core passes to the
  adapter (model request) and to running tools; then persist what was produced with
  `status: 'interrupted'` and a `notice` part.
- **No resume** of a broken stream. After reconnect/reload the client refetches
  `GET /:id/messages` and shows the persisted (possibly interrupted) message — this is
  already how `useChatStream` recovers a background stream. Real resume
  (`Last-Event-ID` + buffered events) is not worth it for a single-user app on Cloud Run
  (instance affinity is not guaranteed).

### 4.5 Versioning

- SSE: `protocol` field in the request, `v` in `meta`/`message.start`. v1 stays until the
  frontend that speaks v2 has been live for one release; then v1 is removed.
- Stored messages: `schemaVersion` absent = v1 (`content` only); `2` = parts. Readers
  normalise v1 to `parts: [{ id: 'p0', index: 0, type: 'text', text: content }]`.
- `ui` parts carry a per-component `version`; unknown component or version → render
  `fallbackText` as markdown.
- Changing the model provider never changes `schemaVersion` or the protocol version.

---

## 5. How it looks in the UI

```
┌ assistant ───────────────────────────────────────────┐
│ ▸ Thought for 3s                                      │ reasoning, collapsed;
│                                                       │ expands to the summary
│ ✓ Searched the web · 3 sources  ▸                     │ activity + sources,
│                                                       │ chips with favicon+title
│ Rents in both cities rose, but Tokyo ...              │ text (markdown)
│                                                       │
│ ┌ Rent index, 2021–2026 ───────────────────────────┐ │ ui: line_chart
│ │  ╭─╮        ── Tokyo                             │ │ (table toggle under it)
│ │ ╭╯ ╰──╮     ── Osaka                             │ │
│ │ ╯     ╰──                                         │ │
│ └ [Show table] ─────────────────────────────────────┘ │
│ The gap widened after 2023 ...                        │ text
└───────────────────────────────────────────────────────┘
  [ Add Nagoya ] [ Show as a table ]                      suggestions
```

While streaming (2026-12-16: one balloon per reply, every turn):

```
                     ╭────────────────╮
                     │ follow-up      │
                     ╰────────────────╯
╭──────────────────────────────────────╮
│ ◌ Thinking…                          │  new reply's balloon (role=status: label only)
│ Reading the question                 │  latest **Heading** of the streamed reasoning
│ I check what is being asked and      │  last 3 lines of the reasoning text (text-xs,
│ which sources would help.            │  not announced by screen readers)
╰──────────────────────────────────────╯
```

When the answer starts, the same balloon:

```
╭──────────────────────────────────────╮
│ Thought for 3s ›                     │  reasoning row (expands inside the balloon)
│ ✓ Searched the web                   │  activity rows, in stream order
│ First, the facts.                    │  answer
│ ──────────────────────────────────── │  divider, only while a later step thinks
│ ◌ Thinking…                          │
│ Wrapping up                          │
╰──────────────────────────────────────╯
```

- Reasoning: collapsed by default, shows "Thought for Ns"; expanded shows the summary as
  markdown. With an empty summary the row is not expandable. While the model is still
  reasoning (2026-12-16), the reasoning is not a row: it streams inside the Thinking
  section of the reply's balloon (below), and the "Thought for Ns" row appears in the same
  balloon when the answer starts. A reasoning
  part that is still open outside a live stream keeps the old "Thinking… <heading>" row.
- Activity: one line per tool call; consecutive activities collapse into a group
  ("Used 2 tools"). Hidden tools produce no part.
- While the turn streams and the answer has not started (nothing visible yet, the last
  visible parts are reasoning, or the last visible part is a finished activity or a
  table/chart while the next step thinks), the reply's balloon shows a Thinking section
  (`ThinkingProgress`): the spinner and "Thinking…" (`role="status"`, polite, label only),
  then the reasoning that follows the last visible answer part (`splitTrailingReasoning`):
  the latest `**Heading**` as a title and the text after it, clamped to its last three
  lines. That reasoning is outside the live region, so screen readers do not announce each
  token. Earlier steps' reasoning stays in the first "Thought for Ns" row. The section is
  driven by the client's stream state, not by a server event, and goes away on the first
  answer text or UI part, on a running activity, on stop, on error and when the turn ends;
  the reasoning then shows as the "Thought for Ns" row (folded into the first one for later
  steps). One balloon per reply (2026-12-16, replaces the follow-up placement inside the
  previous reply from earlier that day): every turn, first or follow-up, gets a new balloon
  below the user's message. It opens with the Thinking section; when the answer starts the
  same balloon holds the Thought row and the answer; a later step's Thinking section sits
  at the bottom of that balloon below a thin divider (no divider when it opens the
  balloon). Nothing about a new turn renders inside an earlier reply. History renders the
  same parts the same way, so a reopened chat looks like the live one. Scrolling (`useBottomFollow`): a send
  and opening another conversation always go to the bottom; streamed updates keep the list
  at its true bottom (`scrollTop = scrollHeight`) until the user scrolls up with real input
  (wheel up, touch drag, scroll keys outside text fields, scrollbar drag). Scroll events
  alone never stop following, so the list's own clamping or follow scrolls cannot turn it
  off (2026-12-16 fix). Following resumes when the user scrolls back down into the bottom
  40 px. With activity
  parts on, the server no longer sends the fixed "Analyzing your message..." `progress`
  event.
- One assistant container. A balloon (the grey bubble) holds a reply's reasoning row,
  activity rows and `text`, `ui` and `notice` parts in stream order (`toSegments` in
  `blocks.ts`, 2026-12-16; before that, reasoning and activity rows also split it). Only a
  `sources` part ends it: the source chips and Search Suggestions render outside any
  balloon, directly after the grounded text, and anything after them (chart, closing
  text, a later step's Thinking) goes into a continuation balloon. So nothing is ever
  placed between grounded text and its Search Suggestions or inside Google's widget. Cards fill the bubble's
  width, and wide content scrolls inside the card (2026-12-15).
- Copy button copies `content` (text + table fallbacks), unchanged behaviour.
- UI copy never names a provider ("Searched the web", not "Searched Google"), except
  where a provider's terms require attribution (open question 5).

**Never shown or stored:** raw chain-of-thought (the core never requests or accepts it),
provider replay data (thought signatures, encrypted reasoning, raw provider parts), raw
tool arguments/results (they can contain the user's saved mistakes, full HN payloads,
format instructions). A provider attribution widget (Google `searchEntryPoint`) is shown
only if required (open question 5). Thought *summaries* are shown and stored, capped
(see 7.2).

---

## 6. Agent loop (provider-neutral core)

### 6.1 Loop

Replace "follow-up only if pass 1 had no text" with a bounded loop in a new
provider-neutral `AgentLoop` (`backend/src/agent/`), not inside `GeminiProvider`:

```
transcript = neutral history (text + ui stand-ins, 8.4) + user message
providerState = undefined
for step in 1..MAX_STEPS:
    stream adapter.streamStep({ system, transcript, tools, providerState, signal, options })
      → map step events to protocol parts as they arrive (4.3)
      → collect this step's tool calls (callId, name, args) in emission order
    providerState = step.end.providerState            // opaque, adapter-owned
    if no tool_call in this step: break
    run the step's corgi tool calls in parallel (Promise.all), each with a timeout;
      render calls are validated, not executed
    transcript += [assistant step (text + tool calls), tool results (one per callId)]
if step limit hit with pending calls: emit notice "Stopped after N tool steps", reason step_limit
```

Every tool call gets exactly one result in the next step (success, error, or render
`{ ok }`), in the order the calls were emitted; Anthropic and OpenAI require this and it
is harmless for Gemini.

Limits (proposed defaults; constants, tested):

| Limit | Value | Why |
|---|---|---|
| `MAX_STEPS` | 5 | briefings need 2; table/chart + search ~3–4 |
| per-tool timeout | 15 s | HN/Anthropic fetches are cached; Firestore fast |
| turn deadline | 90 s | Cloud Run request timeout headroom |
| render tool calls per turn | 4 | keep messages small |
| max output tokens | 15000 per step (today's value), passed to the adapter as `maxOutputTokens` | |
| repetition guard | per text part, as today (moves from the provider to the core) | |

Fixes that fall out of this: tool results are no longer dropped when the model wrote
text first; calls in later steps are executed; replay-state handling becomes one rule
("pass back each step's `providerState` unchanged") owned by the adapter instead of a
special case.

Cost/latency: each extra step re-sends the whole context (input tokens billed again;
provider prompt caching reduces it — automatic on Gemini (implicit) and OpenAI, opt-in
on Anthropic; *verify* the current behaviour of the chosen model). A chart turn is
typically 1 extra step (render call → `{ok:true}` → closing text). Reasoning summaries add
output tokens for the summary text; reasoning tokens are already billed today (Langfuse
records them as `reasoning` usage).

### 6.2 Model adapter contract

```ts
interface ModelAdapter {
  readonly id: string                      // 'gemini', 'stub', ...
  readonly capabilities: {
    tools: boolean                         // false → fenced-block render fallback (section 3)
    parallelToolCalls: boolean
    reasoningSummaries: boolean
    builtinWebSearch: boolean
  }
  streamStep(req: StepRequest): AsyncIterable<StepEvent>
  generateStructured<T>(req: { system: string; prompt: string; schema: JsonSchema;
                               signal: AbortSignal }): Promise<T>   // suggestions, titles
}

interface StepRequest {
  system: string
  transcript: TranscriptItem[]             // neutral: user / assistant text, tool calls, tool results
  tools: ToolSpec[]                        // neutral: name, description, inputSchema (portable JSON Schema)
  builtinTools: ('web_search')[]
  providerState?: ProviderState            // from the previous step of this turn
  reasoning: { summaries: boolean; effort?: 'low' | 'medium' | 'high' }
  maxOutputTokens: number
  signal: AbortSignal
}

type StepEvent =
  | { type: 'reasoning.delta'; text: string }
  | { type: 'reasoning.marker' }            // reasoning happened, no summary text
  | { type: 'text.delta'; text: string }
  | { type: 'tool_call'; callId: string; name: string; args: unknown }
  | { type: 'builtin_tool'; tool: 'web_search'; phase: 'start' | 'end'; queries?: string[] }
  | { type: 'citations'; sources: { title: string; url: string }[]; queries?: string[] }
  | { type: 'step.end'; reason: 'complete' | 'tool_calls' | 'max_tokens' | 'content_filter' | 'other';
      usage?: { input?: number; output?: number; reasoning?: number; cachedInput?: number };
      providerState: ProviderState; raw?: { stopReason?: string } }

type ProviderState = { readonly adapter: string; readonly data: unknown }   // opaque
```

Rules for adapters:

- `callId` is always set; if the provider gives none, the adapter synthesises one and
  maps it back when building the next request.
- `ProviderState` is everything the provider needs replayed *within the turn* (Gemini:
  raw model `Content` with thought signatures and server-side `toolCall` /
  `toolResponse` parts; Anthropic: thinking blocks with signatures; OpenAI: reasoning
  items with `encrypted_content`). The core treats it as opaque: it is held in memory for
  the running turn only and is **never stored in Firestore, sent to the client, or put
  into a part**. Langfuse may record it inside the adapter's own generation span.
- The adapter maps its native stop reason to the neutral `reason` and puts the raw value
  in `raw` (Langfuse only). It maps native usage fields to the neutral `usage`.
- The adapter converts each `ToolSpec.inputSchema` to the provider's tool format and is
  the only code that imports a provider SDK.

The current `AIProvider` (`chatStream → string | suggestions`) is replaced by
`ModelAdapter` + `AgentLoop`; `TitleGenerator` and the suggestion call become core
services built on `adapter.generateStructured` (different model ids are adapter
configuration, see 12.1).

### 6.3 Neutral tool registry

`backend/src/tools/registry.ts` stops importing provider SDK types. Each tool is
`{ name, description, inputSchema, visibility: 'hidden' | 'compact', label, execute }`
where `inputSchema` is JSON Schema generated from a Zod schema (same approach as the UI
catalog, 7.2). Render tools are registered the same way with `kind: 'render'`. Built-in
provider tools are requested by neutral id (`web_search`) and only enabled when the
adapter reports the capability.

---

## 7. Structured UI components

### 7.1 Catalog (v1)

Small, fixed whitelist. No HTML, no JS, no URLs, no styling from the model. Argument
shapes stay inside a **portable JSON Schema subset** that every major provider's tool
calling (including OpenAI strict mode) accepts: objects with fixed keys only (no
free-form maps / `additionalProperties` schemas), optional fields expressed as nullable,
`enum` for closed sets, arrays with `minItems`/`maxItems` checked by the server rather
than relied on. Data is therefore **column-aligned arrays**, not key/value records:

```ts
render_table {
  title: string | null                 // ≤ 120 chars
  columns: { label: string; align: 'left'|'right' | null; format: 'text'|'number'|'percent'|'currency' | null }[]  // 1–12
  rows: (string | number | null)[][]   // 1–200 rows, each row has columns.length cells
  caption: string | null               // ≤ 300 chars, also used as accessible summary
}

render_chart {
  kind: 'bar' | 'line'
  title: string
  x: { label: string; type: 'category' | 'time'; values: (string | number)[] }   // 2–500 points
  series: { label: string; values: (number | null)[] }[]                          // 1–6, each values.length = x.values.length
  yLabel: string | null
  unit: string | null                  // ≤ 12 chars
  stacked: boolean | null              // bar only
}
```

The stored `ui.props` is corgi's component schema, normalised by the server from the
validated args (nulls dropped, keys assigned), so stored props do not change if a
provider needs a different argument encoding later.

Added 2026-12-15 (plan `docs/superpowers/plans/2026-12-15-genui-next.md`, flag value `diagram`):

```ts
render_diagram {
  kind: 'flowchart' | 'state'
  title: string                        // ≤ 120, accessible name
  direction: 'down' | 'right' | null
  nodes: { id: string; label: string;  // id [a-z0-9_] unique, label ≤ 60; 2–24 nodes
           shape: 'step'|'decision'|'start'|'end'|'state' | null
           tone: 'neutral'|'good'|'warn'|'bad' | null }[]
  edges: { from: string; to: string; label: string | null }[]   // 1–40, must name node ids
  caption: string | null
}
```

No data provenance is needed (a diagram explains, the description says not to invent
facts). ui components `flowchart` / `state_diagram`; fallback and history stand-in are the
server outline (nodes with their outgoing edges). The card lays it out with
`@dagrejs/dagre` (lazy), draws its own SVG, offers "Show as list" and "Copy as Mermaid".

Added 2026-12-15 (flag value `sequence`):

```ts
render_sequence {
  title: string
  participants: { id: string; label: string }[]            // 2–6, id [a-z0-9_] unique, label ≤ 30
  messages: { from: string; to: string; label: string;     // 1–30, from/to name participants
              style: 'call' | 'reply' | 'note' | null }[]  // from = to is a self message
  caption: string | null
}
```

No data provenance; ui component `sequence_diagram`; fallback and stand-in are the
message outline. Own layout (lifelines 110 px apart, no library) in the shared diagram
frame (list view, Mermaid copy, 75% minimum scale before scrolling).

Added 2026-12-15 (flag value `flashcards`):

```ts
render_flashcards {
  title: string                                   // ≤ 120
  cards: { front: string; back: string;           // 1–200 each; 1–30 cards
           note: string | null; tag: string | null }[]
}
```

Study material required: `get_english_mistakes` returned without error earlier in the
turn, or the user's message has ≥ 200 characters (pasted notes). Numbers, searches and
other data tools do not count. ui component `flashcards`; fallback and stand-in are the
card list. The card flips, announces the answer, and has Again / Got it / Shuffle /
Start again; progress is session-only (not stored).

Possible later (not in v1, needs a decision): `metric_cards` (2–4 KPI tiles), `pie`.

### 7.2 Validation and limits

- **Server (source of truth):** Zod schemas in `backend/src/ui/catalog.ts`. Core exports
  them as JSON Schema (Zod 4 `z.toJSONSchema`) in `ToolSpec.inputSchema`; each adapter
  maps that to its provider's field (Gemini: 12.4). Extra checks Zod can't express: every
  row has `columns.length` cells, every series has `x.values.length` values, numeric
  values are finite numbers, total serialized props ≤ 64 KB, strings are plain text
  (markdown not interpreted in cells).
- Invalid args → tool result `{ ok: false, errors: [...] }` (first 5 issues, short);
  the model gets one retry; a second failure → no `ui` part, the model is told to
  write the data as a markdown table instead. This uses only the generic "tool result"
  mechanism every provider has.
- **Client:** the same schemas (copied file, or a tiny shared `schemas/` package —
  open question 8) run again before rendering; a part that fails, has an unknown
  component or a newer `version` renders `fallbackText` as markdown.
- `fallbackText` is built **by the server** from validated props (a GFM table), never
  taken from the model.
- Limits per message: ≤ 4 `ui` parts, reasoning summary ≤ 8 000 chars (truncated with
  "…"), ≤ 20 sources, total message doc ≤ 256 KB (far below Firestore's 1 MiB); over
  the limit → drop `ui` parts from the end and keep their `fallbackText`.

### 7.3 Rendering, accessibility, mobile

- Table: real `<table>` with `<caption>`, `<th scope="col">`, numeric columns
  right-aligned, horizontal scroll container (as `MarkdownMessage` already does), sticky
  first column on narrow screens, "show all N rows" after 20.
- Charts: the frontend has **no chart library today**. Recommendation: two small
  hand-written SVG components (bar, line) — no dependency, easy to test, consistent with
  the Tailwind styling; alternative is lazy-loaded Recharts (open question 7). Each chart
  has `role="img"` + `aria-label` from title/summary and a "Show table" toggle that renders
  the same data through the table component (screen readers and copy-paste). Colour
  palette with ≥ 3:1 contrast, series also distinguished by dash/marker, not colour only.
- Width: cards use the full message column on mobile (`max-w-full`), 16:10 aspect,
  touch tooltips on tap.

---

## 8. Persistence

### 8.1 Format

**One message document with a `parts` array** (recommended), not a subcollection:

```json
{
  "role": "assistant",
  "schemaVersion": 2,
  "status": "complete",
  "createdAt": "<Timestamp>",
  "content": "Rents in both cities rose, but Tokyo ...\n\n| Year | Tokyo | Osaka |\n...\n\nThe gap widened ...",
  "suggestions": ["Add Nagoya", "Show as a table"],
  "parts": [
    { "id": "p0", "index": 0, "type": "reasoning", "summary": "**Planning the comparison** ...", "durationMs": 3400 },
    { "id": "p1", "index": 1, "type": "activity", "tool": "web_search", "label": "Searched 3 queries", "status": "done", "durationMs": 2100 },
    { "id": "p2", "index": 2, "type": "sources", "queries": ["..."], "sources": [{ "title": "...", "url": "https://..." }] },
    { "id": "p3", "index": 3, "type": "text", "text": "Rents in both cities rose, but Tokyo ..." },
    { "id": "p4", "index": 4, "type": "ui", "component": "line_chart", "version": 1, "props": { "...": "..." }, "fallbackText": "| Year | Tokyo | Osaka |\n..." },
    { "id": "p5", "index": 5, "type": "text", "text": "The gap widened after 2023 ..." }
  ]
}
```

No field names the provider or model. (Which model produced a turn is visible in
Langfuse; open question 16 asks whether to also store a neutral `model` string.)

Why one doc: a message is always read and written as a unit, parts are small after the
caps above, ordering is the array order, and the existing `orderBy('createdAt')` query
and `deleteConversation` batch keep working unchanged. A subcollection would add N reads
per message and a second delete level for no benefit at this size.

Written **once** at the end of the turn (or on interrupt/error), not per delta — same as
today, which keeps Firestore writes at 2 per turn.

### 8.2 What is stored for thinking and tools

| Data | Stored? |
|---|---|
| reasoning summary | yes, capped (open question 2: maybe not at all) |
| raw reasoning / chain-of-thought | never requested or accepted |
| provider replay state (`ProviderState`: thought signatures, encrypted reasoning, raw provider parts) | **no** (only needed inside the running turn; *verify* for Gemini, 12.2) |
| tool name, label, status, duration | yes (`activity`) |
| tool arguments / results | **no** (results stay in Langfuse traces, as today) |
| search queries + source title/url | yes (`sources`) |
| `ui` props (validated, normalised) | yes |

### 8.3 Backward compatibility and security rules

- **Read old, write new.** `getMessages` returns `parts` for every message, synthesising
  a single text part for docs without `schemaVersion`. **No backfill**: old docs stay as
  they are; nothing to migrate or roll back in data.
- `content` is still written for every new message, so an old frontend (v1 rendering)
  still shows the text and table fallbacks of a new message.
- Firestore rules stay deny-all for clients (Admin SDK only). The rules workflow keeps
  its existing test; no new rules.
- `english_mistakes` unchanged.

### 8.4 History sent back to the model

- Previous turns (core builds a neutral transcript; the adapter converts it to the
  provider's message format): assistant text from `text` parts plus, for each `ui` part,
  a short text stand-in (`[table "Rent index": columns …, 12 rows]` + its `fallbackText`)
  so the model can refer to "the chart above". Reasoning, activity and sources are not
  replayed (they would cost tokens and change behaviour). Because history is text only,
  it is valid for any provider, and switching providers mid-conversation works.
- Current turn: the neutral transcript items of each step (text, tool calls, tool
  results) plus the previous step's opaque `providerState`, which the adapter uses to
  rebuild the exact native request (for Gemini: raw `Content` with signatures, 12.2).
- Optional later: store the turn's tool calls/results (in neutral form) so later turns
  can see earlier tool results (e.g. "what did the briefing say about X"). Not in this plan.

---

## 9. Migration path

Each step ships separately, keeps `npm test` + e2e green, and is reversible by redeploying
the previous revision (no data migration in any step).

| # | Step | Flag / compat | Tests change |
|---|---|---|---|
| 0 | **SDK swap** `@google/generative-ai` → `@google/genai`, same behaviour (two-pass, text only). Re-check model ids. SDK types stay inside the Gemini provider file. | none; pure refactor | `GeminiProvider*.test.ts` mocks rewritten against the new SDK; behaviour cases kept 1:1 |
| 0.5 | **Neutral seams**, same behaviour: `ModelAdapter` + `AgentLoop` (still two-pass rule), `GeminiAdapter` from `GeminiProvider`; neutral tool registry (Zod → JSON Schema, no SDK types); suggestions and titles via `generateStructured`; repetition guard moves to the core; Langfuse usage mapping moves into the adapter (neutral span names, open question 17). | none; pure refactor | core tests against a fake adapter (scripted step events); adapter tests keep the Gemini-specific cases (signatures, thought filter, googleSearch toggle) |
| 1 | **Parts envelope, text only.** Core yields typed parts; route emits v2 when `protocol: 2`, v1 otherwise; Firestore writes `parts` + `content` + `schemaVersion: 2`; `getMessages` normalises old docs. Frontend: reducer over parts, `AssistantMessage` renders text parts (looks identical). Add abort on client and server (`status: interrupted`). | v2 only when the client asks; old docs readable | new route tests for v2 sequence; v1 tests kept; `api.test.ts` for v2 parser; e2e unchanged (still one text part) |
| 2 | **Activity + notices.** Tool progress becomes `activity` parts; truncation/repetition become `notice` parts (v1 keeps inline text notices). | `GENUI_ACTIVITY` env flag on backend | core tests assert part order |
| 3 | **Multi-step loop** (section 6) replacing the no-text rule. | `AGENT_MAX_STEPS` (1 = today's behaviour approx.) | replace "follow-up only when no text" tests with core loop tests: text+tool, tool in step 2, step limit, parallel calls, timeout, one result per call id; Gemini adapter test: `providerState` round trip with a signature on an empty-text part |
| 4 | **Reasoning summaries** (Gemini: `includeThoughts: true`) + **sources** from citations (Gemini: grounding). | `GENUI_REASONING`, `GENUI_SOURCES` | core: "maps reasoning events to a reasoning part, never to text"; Gemini adapter: "thought parts become `reasoning.delta`, grounding becomes `citations`" |
| 5 | **Tables** (`render_table`, catalog, server/client validation, fallback). | `GENUI_UI_COMPONENTS=table` | catalog unit tests (valid/invalid/oversize, portable-schema check), renderer tests, stub adapter gains a scripted table turn; e2e asserts a `table` role |
| 6 | **Charts** (`render_chart` bar/line + "Show table"). | `GENUI_UI_COMPONENTS=table,chart` | same pattern; a11y assertions (`role="img"`, accessible name) |
| 7 | Remove v1 protocol and flags once stable. | — | delete v1 tests |

Rollback: flags off (backend env var, no redeploy of the frontend needed) or redeploy the
previous Cloud Run revision. Messages written by a later step still render on earlier
frontends through `content`.

The e2e stub becomes a **`StubModelAdapter`** that yields scripted step events, so e2e
runs the real `AgentLoop`, render validation and part mapping (only the model is fake).
It keeps a "plain text" script so the existing e2e expectations stay valid. The stub also
serves as the second implementation that keeps the adapter contract honest.

---

## 10. Risks

- **Model compliance:** the model may write markdown tables instead of calling
  `render_table`, or call it for trivial data. Mitigation: prompt guidance with thresholds
  (e.g. ≥ 4 rows or numeric comparison), and markdown tables still render fine. The
  guidance lives in the neutral system prompt; tool-calling behaviour differs per model,
  so re-check it when the model or provider changes.
- **Hallucinated numbers in charts** look more authoritative than prose. Mitigation:
  charts only after a data-bearing tool/search in the same turn? (open question 4).
- **Replay-state errors** if any provider replay data is dropped while looping (Gemini:
  HTTP 400 on missing thought signatures — the exact bug corgi already had). Mitigation:
  the adapter alone owns `providerState` and passes it back untouched; regression test in
  the Gemini adapter with a signature on an empty-text part.
- **Leaky abstraction:** a neutral contract designed with one real adapter can still hide
  Gemini assumptions. Mitigation: the stub adapter, the cross-provider check in section 13,
  and open question 15.
- **Latency:** reasoning summaries and extra steps add seconds; first visible output gets
  *earlier* (reasoning part opens immediately), but total time goes up for tool turns.
- **Cost:** extra steps re-bill input tokens; reasoning summaries add output tokens.
  Langfuse already tracks usage per generation — add a per-turn total to watch it.
- **Pre-existing XSS-adjacent risk:** `MarkdownMessage` uses `rehype-raw` without
  sanitization, so model-produced HTML is rendered. More model output types make this
  more relevant; consider `rehype-sanitize` or dropping `rehype-raw` (separate change).
- **Provider display rules:** Google's terms for Grounding with Google Search may
  require showing the Search Suggestions (`searchEntryPoint`) when grounded results are
  shown. corgi doesn't today. Needs checking regardless of this project (open question 5).
  Other providers' search tools may have their own citation-display rules.
- **Model id drift:** `gemini-3.5-flash` may already be forwarded to a newer model;
  behaviour of reasoning summaries differs between models (adapter config, 12.1).

---

## 11. Open questions (for you to decide)

1. **Approach:** A (own protocol + neutral core, recommended), B (Vercel AI SDK) or C
   (Interactions API)? Note: the neutrality goal is B's strongest argument, since the AI
   SDK is already multi-provider; A gets the same property through `ModelAdapter`.
2. **Thinking summaries:** show them at all? Store them in Firestore, or show only live
   and keep just "Thought for Ns"?
3. **Visibility of tools:** keep `save_english_mistake` fully hidden? Show web search
   as an activity line every time it's used?
4. **When may the model draw charts:** any time, or only from data obtained by a tool /
   search in the same turn (no charts from model memory)?
5. **Sources and Google's grounding display requirement:** show source chips + the
   `searchEntryPoint` widget (which is Google-provided HTML, needs sandboxing), or check
   the terms first and decide? If the widget is required, it would be the only
   provider-specific UI; proposed shape: an optional `attribution` on the `sources` part
   (`{ provider: string; html: string }`), set only by an adapter that must show one and
   rendered in a sandboxed iframe — not in the core part model until decided.
6. **Placement of sources:** one `sources` part at the top of the turn (ChatGPT-like) or
   where the search happened in the sequence? (Providers report citations at different
   times — per step for Gemini, per text span for Anthropic/OpenAI — so "where it
   happened" means "after the step that searched".)
7. **Chart rendering:** hand-written SVG (no dependency, recommended) or a library
   (Recharts, lazy-loaded)?
8. **Schema sharing:** copy the Zod catalog into both packages, or introduce a small
   shared package (the repo has none today)?
9. **Component catalog v1:** table + bar + line only, or also metric cards / pie?
10. **Limits:** OK with `MAX_STEPS = 5`, 90 s turn deadline, ≤ 4 components per message?
11. **Model:** stay on `gemini-3.5-flash` id or move to the current Flash model before
    step 4 (reasoning summaries)? Also re-check `gemini-2.5-flash-lite` for titles/suggestions.
12. **Order of work:** do step 0 (SDK swap) first as its own PR, or fold it into step 1?
13. **Neutral seams timing (new):** do step 0.5 (`ModelAdapter`, `AgentLoop`, neutral
    registry) as its own refactor PR before parts (recommended), or merge it into step 0
    or step 1?
14. **Catalog argument shape (new):** accept column-aligned arrays (`rows: cell[][]`,
    `series[].values`) so the schema is portable to OpenAI strict mode, or keep keyed
    records (`Record<string, …>`) which read more naturally but only work in non-strict
    tool calling?
15. **Proof of neutrality (new):** rely on the stub adapter + section 13 mapping, or also
    spike a second real adapter (Anthropic or OpenAI) behind a flag before step 3?
16. **Store the model (new):** add a neutral `model?: string` (e.g. `"gemini-3.5-flash"`)
    to stored assistant messages for debugging, or keep model information in Langfuse only?
17. **Langfuse naming (new):** rename spans to neutral names (`model-step`,
    `suggestions`, with `provider`/`model` as attributes) now, which breaks continuity
    with existing `gemini-*` dashboards, or keep the old names?

---

## 12. Gemini adapter

Everything in this section is internal to `backend/src/providers/gemini/` (or the current
`GeminiProvider.ts` renamed `GeminiAdapter.ts`). Nothing here is visible to the core,
the protocol, Firestore or the frontend.

### 12.1 Configuration

- SDK: `@google/genai` (step 0). Only this adapter imports it.
- Model ids from `backend/src/config/gemini.ts`: chat `gemini-3.5-flash` (open question
  11), suggestions/titles `gemini-2.5-flash-lite` via `generateStructured`.
- API key `GEMINI_API_KEY`, read in the composition root (`app.ts`) and passed in.
- Neutral `reasoning.summaries` → `thinkingConfig.includeThoughts`; neutral
  `reasoning.effort` → `thinkingConfig.thinkingLevel` (Gemini 3+; never set together with
  `thinkingBudget`). Thinking cannot be turned off on Gemini 3+.
- Neutral `builtinTools: ['web_search']` → `tools: [{ googleSearch: {} }]` plus
  `toolConfig.includeServerSideToolInvocations` when combined with functions.
- `generateStructured` → `responseMimeType: 'application/json'` + `responseJsonSchema`.

### 12.2 Thought signatures and replay state

- `ProviderState.data` = the raw model `Content` of each step so far in the turn (all
  parts, including empty-text parts that carry a `thoughtSignature`, and server-side
  `toolCall` / `toolResponse` parts), plus the synthesised-id map (12.4).
- The next `streamStep` builds `contents` = text history + user message + for each
  previous step: raw model `Content` unchanged, then a user `Content` with the
  `functionResponse` parts for that step's calls.
- Signatures are never surfaced as step events, never stored, never sent to the client.
  *Verify:* signatures from earlier, completed turns are not validated (the design relies
  on text-only history for earlier turns).

### 12.3 Stream mapping (Gemini part → step event)

| Gemini stream part | Step event |
|---|---|
| `thought: true`, text | `reasoning.delta` |
| `thought: true`, empty text (signature only) | none (kept in `ProviderState`) |
| text (not thought) | `text.delta` |
| `functionCall` | `tool_call` (`callId` = `functionCall.id` or synthesised) |
| `toolCall` / `toolResponse` for Google Search | `builtin_tool` `web_search` `start` / `end` (queries if present); raw parts kept in `ProviderState` |
| `groundingMetadata` on a chunk | accumulate; `citations` before `step.end` with `webSearchQueries` → `queries`, `groundingChunks[].web` → `{ title, url }` (`groundingSupports` segment offsets ignored in v1) |
| `searchEntryPoint.renderedContent` | dropped unless open question 5 decides to show it |
| `finishReason` | `step.end.reason`: `STOP` → `complete` (or `tool_calls` if the step had function calls), `MAX_TOKENS` → `max_tokens`, `SAFETY` / `RECITATION` / `PROHIBITED_CONTENT` / `BLOCKLIST` / `SPII` → `content_filter`, others → `other`; raw value in `raw.stopReason` |
| `usageMetadata` | `usage`: `promptTokenCount` → `input`, `candidatesTokenCount` → `output`, `thoughtsTokenCount` → `reasoning`, `cachedContentTokenCount` → `cachedInput` |

### 12.4 Function declarations and results

- `ToolSpec.inputSchema` (portable JSON Schema from Zod) → `functionDeclarations[]` with
  `parametersJsonSchema` (*verify* the field name in `@google/genai` when implementing).
- Results → `functionResponse { id, name, response }`; ids matched to `functionCall.id`
  when Gemini sent one, otherwise the adapter keeps the order/name mapping it used to
  synthesise `callId`.
- Parallel calls are reported in emission order; the signature sits on the first call
  and stays inside `ProviderState`.

### 12.5 Caching, cost, observability

- Implicit caching applies to repeated prefixes (*verify* for 3.x Flash); no explicit
  cache objects.
- The adapter owns the Langfuse generation span per step (model id, raw input/output,
  raw `finishReason`, usage); core spans (`chat`, tool spans) stay provider-neutral.

### 12.6 Not used

- **Interactions API**: not used; could replace `generateContent` *inside* this adapter
  later (open question 1, approach C) without changing the core.
- Structured output for chat turns: not used (section 3).

---

## 13. Cross-provider check (not built)

A sanity check that the neutral contract fits two other APIs, as of 2026-12-13. Not part
of the plan; it only shows nothing in sections 4–9 would have to change.

| Step event | Anthropic Messages | OpenAI Responses |
|---|---|---|
| `reasoning.delta` / `reasoning.marker` | `thinking` block deltas (summarized) / `redacted_thinking` | `reasoning_summary_text.delta` / reasoning item without summary |
| `text.delta` | `text` block deltas | `output_text.delta` |
| `tool_call` | `tool_use` block (`id`, `input`) | `function_call` item (`call_id`, `arguments`) |
| `builtin_tool` | `server_tool_use` (`web_search`) + `web_search_tool_result` | `web_search_call` item |
| `citations` | `citations` on text blocks (`url`, `title`) | `url_citation` annotations on `output_text` |
| `step.end.reason` | `end_turn` → `complete`, `tool_use` → `tool_calls`, `max_tokens` → `max_tokens`, `refusal` → `content_filter`; `pause_turn` handled inside the adapter by continuing | `completed` → `complete`/`tool_calls`, `incomplete` (`max_output_tokens`) → `max_tokens`, (`content_filter`) → `content_filter` |
| `ProviderState` | assistant content blocks incl. thinking `signature` | reasoning items with `encrypted_content` (`store: false`) |
| tool results | `tool_result` (`is_error`) per `tool_use_id` | `function_call_output` per `call_id` |
| render schema | `input_schema` | `parameters` with `strict: true` (needs the portable subset, 7.1) |

---

## Sources

- Gemini thinking (thought summaries, `thinkingLevel`): https://ai.google.dev/gemini-api/docs/generate-content/thinking
- Thought signatures: https://ai.google.dev/gemini-api/docs/thought-signatures , https://docs.cloud.google.com/vertex-ai/generative-ai/docs/thought-signatures
- Combining built-in tools and function calling: https://ai.google.dev/gemini-api/docs/tool-combination
- Gemini 3 developer guide / tools: https://ai.google.dev/gemini-api/docs/gemini-3 , https://ai.google.dev/gemini-api/docs/tools
- Gemini 3.5 Flash: https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/gemini/3-5-flash , https://ai.google.dev/gemini-api/docs/whats-new-gemini-3.5
- Structured output + grounding report: https://discuss.ai.google.dev/t/grounding-metadata-grounding-chunks-grounding-supports-empty-when-using-structured-output-with-google-search-tool/113240
- Interactions API: https://ai.google.dev/gemini-api/docs/migrate-to-interactions , https://ai.google.dev/gemini-api/docs/interactions/streaming
- `@google/generative-ai` retirement: https://npmjs.com/package/@google/generative-ai , https://github.com/google-gemini/deprecated-generative-ai-js
- Vercel AI SDK stream protocol / UIMessage: https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol
- OpenAI Responses streaming events: https://developers.openai.com/api/reference/resources/responses/streaming-events
- OpenAI Responses create (reasoning `encrypted_content`, `url_citation`): https://developers.openai.com/api/reference/resources/responses/methods/create , https://community.openai.com/t/how-to-use-reasoning-encrypted-content-with-store-false-stateless/1286934 , https://community.openai.com/t/structured-output-breaks-annotation/1365140
- Anthropic thinking and preserved thinking with tools: https://platform.claude.com/docs/en/build-with-claude/thinking , https://platform.claude.com/docs/en/build-with-claude/preserved-thinking
- Anthropic web search tool (citations): https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool
- A2UI: https://github.com/google/A2UI , https://developers.googleblog.com/en/introducing-a2ui-an-open-project-for-agent-driven-interfaces/
