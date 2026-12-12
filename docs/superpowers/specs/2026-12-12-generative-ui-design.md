# Generative UI and interleaved assistant output — design

Date: 2026-12-12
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

Scope of this document: the streaming protocol, the agent loop, the UI component catalog,
persistence, and a migration in small steps. **Excluded:** an implementation plan with
tasks (written after this is approved), any visual redesign of the chat beyond the new
part renderers, user-editable or interactive widgets (forms, buttons that call back into
the agent), image generation, and file upload.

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

## 2. Current external facts (checked 2026-12-12)

Summarised from current docs; links at the end. Items marked *verify* had conflicting sources.

**Gemini (`generateContent`, `@google/genai`)**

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
  it forces the *whole* response to be JSON — not suited for interleaved prose.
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
  per part and a version header.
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

### A. Own typed-parts protocol on `@google/genai` `generateContent` (recommended)

Keep Express + SSE + our React components. Replace the string stream with a small,
versioned parts protocol modelled on the AI SDK / Responses API. Write our own
multi-step loop. UI components are emitted through "render" function declarations.

- \+ Smallest new surface; keeps the existing tests' style, Langfuse spans, repetition
  guard, suggestion call, StubAIProvider for e2e.
- \+ Full control over what is stored and shown (thinking summaries, tool visibility).
- \+ Stateless API: no conversation data kept at Google beyond the request.
- − We write and maintain the loop, the part reducer, and the protocol (~a few hundred lines each side).

### B. Adopt the Vercel AI SDK (`ai` + `@ai-sdk/google` + `@ai-sdk/react` `useChat`)

Backend: `streamText` with tools and `stopWhen: stepCountIs(n)`, pipe the UI message
stream to Express. Frontend: `useChat`, render `message.parts`.

- \+ Parts model, loop, tool states, reasoning parts and data parts out of the box.
- − Replaces `useChatStream` and its carefully tested abandon/refetch race handling.
- − Google-specific features (signature handling, server-side tool invocation circulation,
  grounding `searchEntryPoint`) depend on the provider adapter keeping up; this is
  exactly where corgi already had a 400 bug.
- − Large dependency on both sides; the parts schema it persists is its own (tied to SDK major versions).

### C. Gemini Interactions API

Use Google's step-based stream directly and map steps to parts; keep history server-side
via `previous_interaction_id`.

- \+ Steps (`thought`, function call, text) already ordered and typed; less history plumbing.
- − Conversation state stored at Google by default (privacy / retention question).
- − Newer API, migrates the provider *and* changes the state model at once; ties the UI
  protocol to one vendor's step format.

**Recommendation: A**, with the part shapes deliberately close to AI SDK `UIMessage`
parts so B stays possible later. C is worth revisiting if Google deprecates
`generateContent` for new models.

### How the model emits a UI component (sub-decision)

| Option | How | Verdict |
|---|---|---|
| **Render tools** (`render_table`, `render_chart`) | Function declarations with a JSON schema. The model calls them mid-turn; the server validates the args and turns them into a `ui` part; the function response back to the model is `{ ok: true, id }` or `{ ok: false, errors }` so it can fix and retry once. | **Recommended.** Native to the loop, ordered naturally between text parts, validated before anything reaches the client, schema shown to the model. Costs one extra model step per component. |
| Structured output (`responseJsonSchema`) | Whole response is a JSON document of parts. | No streaming prose, breaks grounding metadata (reported), forces JSON for every turn. |
| Fenced JSON in markdown (` ```corgi-chart {...}``` `) | Parse code fences on the client. | Zero extra calls, but no schema enforcement at generation time, partial JSON while streaming, and fragile ordering. Keep only as a *fallback reader* if the model writes one anyway. |

---

## 4. Part model

### 4.1 Types

```ts
type PartBase = { id: string; index: number }

type Part =
  | PartBase & { type: 'text'; text: string }
  | PartBase & { type: 'reasoning'; summary: string; durationMs?: number }
  | PartBase & { type: 'activity'; tool: string; label: string;
                 status: 'running' | 'done' | 'error'; durationMs?: number }
  | PartBase & { type: 'sources'; queries: string[];
                 sources: { title: string; url: string }[];
                 searchEntryPointHtml?: string }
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

- `id` = `p0`, `p1`, ... unique within the message; `index` = position, assigned by the
  server in emission order and never reordered. The array order *is* the render order.
- `content` stays: the concatenation of `text` parts (plus each `ui.fallbackText`). It
  keeps copy, `lastMessage`, the suggestion prompt and old clients working.
- `suggestions` stay a message field, not a part: they always render last and are
  produced after the stream.
- `activity` replaces the current single `progress` line. Tools declare a visibility:
  `save_english_mistake` is **hidden** (the prompt says not to mention corrections);
  `get_english_mistakes`, briefings and Google Search are **compact**.
- `sources` comes from `groundingMetadata` (`webSearchQueries`, `groundingChunks[].web`).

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
| `message.end` | `{ status, finishReason? }` | persisted; stream closes after this |
| `error` | `{ message }` | as today; preceded by a `notice` part if text was already shown |

`ui` and `sources` parts are only sent as complete `part.start` + `part.end` (no deltas).
`activity` gets `part.start` (running) and `part.end` (done/error + duration).

Example stream for *"Compare Tokyo and Osaka rent over 5 years, with a chart"*:

```
data: {"type":"message.start","messageId":"m_8f2"}
data: {"type":"part.start","index":0,"part":{"id":"p0","type":"reasoning","summary":""}}
data: {"type":"part.delta","index":0,"delta":{"text":"**Planning the comparison** I'll look up recent rent indices..."}}
data: {"type":"part.end","index":0,"part":{"id":"p0","index":0,"type":"reasoning","summary":"**Planning the comparison** ...","durationMs":3400}}
data: {"type":"part.start","index":1,"part":{"id":"p1","type":"activity","tool":"google_search","label":"Searching the web","status":"running"}}
data: {"type":"part.end","index":1,"part":{"id":"p1","index":1,"type":"activity","tool":"google_search","label":"Searched 3 queries","status":"done","durationMs":2100}}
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
data: {"type":"message.end","status":"complete","finishReason":"STOP"}
```

### 4.3 Mapping Gemini parts to our parts (server)

The server holds one "open" part at a time:

| Gemini stream part | Action |
|---|---|
| `thought: true`, text | open/append `reasoning`; start timer at first thought |
| text (not thought) | close open reasoning (set `durationMs`), open/append `text` |
| `functionCall` render_* | close open part; validate; emit `ui` (or feed errors back) |
| `functionCall` other tool | close open part; emit `activity` running; execute; `part.end` done |
| `toolCall` / `toolResponse` (Google Search, server side) | `activity` for search; keep raw parts for the next request |
| `thoughtSignature` (any part, possibly empty text) | **never forwarded**; kept in the in-memory raw `Content` for the loop |
| `groundingMetadata` on a chunk | accumulate; emit a `sources` part when the step ends (placed before the step's text if the step had text — see open question 6) |
| `finishReason` MAX_TOKENS / repetition guard | `notice` part (replaces the inline `*⚠️ ...*` text notices) |

### 4.4 Cancellation and resume

- Client: `AbortController` on the fetch (new "Stop" button replaces Send while streaming;
  `abandon()` in `useChatStream` also aborts instead of only bumping `generation`).
- Server: `req.on('close')` → abort the Gemini request and tool calls, then persist what
  was produced with `status: 'interrupted'` and a `notice` part.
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

While streaming:

```
│ ◌ Thinking… 2s                       │  reasoning part open (timer, last heading of summary)
│ ◌ Fetching Hacker News front page…   │  activity running (label = tool's progress text)
```

- Reasoning: collapsed by default, shows "Thought for Ns"; expanded shows the summary as
  markdown. While open, show only the latest bold heading of the summary (Gemini
  summaries tend to come as `**Heading** text` blocks).
- Activity: one line per tool call; consecutive activities collapse into a group
  ("Used 2 tools"). Hidden tools produce no part.
- The single `ThinkingProgress` line stays for the time before the first part
  ("Analyzing your message…").
- One assistant container instead of one balloon: text parts keep the grey balloon style;
  `ui` parts are full-width cards (max-w 100%) so tables and charts get room on mobile.
- Copy button copies `content` (text + table fallbacks), unchanged behaviour.

**Never shown or stored:** raw chain-of-thought (Gemini doesn't return it), thought
signatures, raw tool arguments/results (they can contain the user's saved mistakes, full
HN payloads, format instructions), `searchEntryPoint` is shown only if required (open
question 5). Thought *summaries* are shown and stored, capped (see 7.2).

---

## 6. Agent loop

Replace "follow-up only if pass 1 had no text" with a bounded loop in `GeminiProvider`:

```
contents = history (text) + user message
for step in 1..MAX_STEPS:
    stream generateContent(contents, tools, thinkingConfig{includeThoughts:true})
      → map parts to protocol parts as they arrive (4.3)
      → collect raw model Content (all parts, signatures intact)
    if no functionCall in this step: break
    run the step's function calls in parallel (Promise.all), each with a timeout
    contents += [raw model Content, user Content(functionResponse parts, ids matched)]
if step limit hit with pending calls: emit notice "Stopped after N tool steps", break
```

Limits (proposed defaults; constants, tested):

| Limit | Value | Why |
|---|---|---|
| `MAX_STEPS` | 5 | briefings need 2; table/chart + search ~3–4 |
| per-tool timeout | 15 s | HN/Anthropic fetches are cached; Firestore fast |
| turn deadline | 90 s | Cloud Run request timeout headroom |
| render tool calls per turn | 4 | keep messages small |
| `maxOutputTokens` | 15000 per step (today's value) | |
| repetition guard | per text part, as today | |

Fixes that fall out of this: tool results are no longer dropped when the model wrote
text first; calls in later steps are executed; signature handling becomes one rule
("append the raw model Content of every step") instead of a special case.

Cost/latency: each extra step re-sends the whole context (input tokens billed again;
implicit caching should reduce it — *verify* current caching behaviour for 3.x Flash).
A chart turn is typically 1 extra step (render call → `{ok:true}` → closing text).
`includeThoughts` itself adds output tokens for the summary text; thinking tokens are
already billed today (`thoughtsTokenCount` is in Langfuse).

---

## 7. Structured UI components

### 7.1 Catalog (v1)

Small, fixed whitelist. No HTML, no JS, no URLs, no styling from the model.

```ts
render_table {
  title?: string                       // ≤ 120 chars
  columns: { key: string; label: string; align?: 'left'|'right'; format?: 'text'|'number'|'percent'|'currency' }[]  // 1–12
  rows: Record<string, string | number | null>[]                                                                  // 1–200
  caption?: string                     // ≤ 300 chars, also used as accessible summary
}

render_chart {
  kind: 'bar' | 'line'
  title: string
  x: { key: string; label: string; type: 'category' | 'time' }
  series: { key: string; label: string }[]          // 1–6
  data: Record<string, string | number | null>[]    // 2–500 points
  yLabel?: string
  unit?: string                                     // ≤ 12 chars
  stacked?: boolean                                 // bar only
}
```

Possible later (not in v1, needs a decision): `metric_cards` (2–4 KPI tiles), `pie`.

### 7.2 Validation and limits

- **Server (source of truth):** Zod schemas in `backend/src/ui/catalog.ts`; the function
  declarations are generated from them (Zod 4 `z.toJSONSchema` →
  `parametersJsonSchema` in `@google/genai` — *verify* the SDK field when implementing).
  Extra checks Zod can't express: every row/data key exists in `columns`/`series`/`x`,
  numeric series values are finite numbers, total serialized props ≤ 64 KB, strings are
  plain text (markdown not interpreted in cells).
- Invalid args → function response `{ ok: false, errors: [...] }` (first 5 issues, short);
  the model gets one retry; a second failure → no `ui` part, the model is told to
  write the data as a markdown table instead.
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
    { "id": "p1", "index": 1, "type": "activity", "tool": "google_search", "label": "Searched 3 queries", "status": "done", "durationMs": 2100 },
    { "id": "p2", "index": 2, "type": "sources", "queries": ["..."], "sources": [{ "title": "...", "url": "https://..." }] },
    { "id": "p3", "index": 3, "type": "text", "text": "Rents in both cities rose, but Tokyo ..." },
    { "id": "p4", "index": 4, "type": "ui", "component": "line_chart", "version": 1, "props": { "...": "..." }, "fallbackText": "| Year | Tokyo | Osaka |\n..." },
    { "id": "p5", "index": 5, "type": "text", "text": "The gap widened after 2023 ..." }
  ]
}
```

Why one doc: a message is always read and written as a unit, parts are small after the
caps above, ordering is the array order, and the existing `orderBy('createdAt')` query
and `deleteConversation` batch keep working unchanged. A subcollection would add N reads
per message and a second delete level for no benefit at this size.

Written **once** at the end of the turn (or on interrupt/error), not per delta — same as
today, which keeps Firestore writes at 2 per turn.

### 8.2 What is stored for thinking and tools

| Data | Stored? |
|---|---|
| thought summary | yes, capped (open question 2: maybe not at all) |
| raw thoughts / chain-of-thought | n/a — not returned by Gemini |
| thought signatures | **no** (only needed inside the running turn; *verify* 2.x note) |
| tool name, label, status, duration | yes (`activity`) |
| tool arguments / results | **no** (results stay in Langfuse traces, as today) |
| grounding queries + source title/url | yes (`sources`) |
| `ui` props (validated) | yes |

### 8.3 Backward compatibility and security rules

- **Read old, write new.** `getMessages` returns `parts` for every message, synthesising
  a single text part for docs without `schemaVersion`. **No backfill**: old docs stay as
  they are; nothing to migrate or roll back in data.
- `content` is still written for every new message, so an old frontend (v1 rendering)
  still shows the text and table fallbacks of a new message.
- Firestore rules stay deny-all for clients (Admin SDK only). The rules workflow keeps
  its existing test; no new rules.
- `english_mistakes` unchanged.

### 8.4 History sent back to Gemini

- Previous turns: `role: model` content built from `text` parts plus, for each `ui` part,
  a short text stand-in (`[table "Rent index": columns …, 12 rows]` + its `fallbackText`)
  so the model can refer to "the chart above". Reasoning, activity and sources are not
  replayed (they would cost tokens and change behaviour).
- Current turn: raw model `Content` of each step, unchanged, including `thoughtSignature`,
  `toolCall`/`toolResponse` parts — exactly the rule the current follow-up already obeys.
- Optional later: store the turn's raw function calls/responses so later turns can see
  earlier tool results (e.g. "what did the briefing say about X"). Not in this plan.

---

## 9. Migration path

Each step ships separately, keeps `npm test` + e2e green, and is reversible by redeploying
the previous revision (no data migration in any step).

| # | Step | Flag / compat | Tests change |
|---|---|---|---|
| 0 | **SDK swap** `@google/generative-ai` → `@google/genai`, same behaviour (two-pass, text only). Re-check model ids. | none; pure refactor | `GeminiProvider*.test.ts` mocks rewritten against the new SDK; behaviour cases kept 1:1 |
| 1 | **Parts envelope, text only.** Provider yields typed events; route emits v2 when `protocol: 2`, v1 otherwise; Firestore writes `parts` + `content` + `schemaVersion: 2`; `getMessages` normalises old docs. Frontend: reducer over parts, `AssistantMessage` renders text parts (looks identical). Add abort on client and server (`status: interrupted`). | v2 only when the client asks; old docs readable | new route tests for v2 sequence; v1 tests kept; `api.test.ts` for v2 parser; e2e unchanged (still one text part) |
| 2 | **Activity + notices.** Tool progress becomes `activity` parts; truncation/repetition become `notice` parts (v1 keeps inline text notices). | `GENUI_ACTIVITY` env flag on backend | provider tests assert part order |
| 3 | **Multi-step loop** (section 6) replacing the no-text rule. | `AGENT_MAX_STEPS` (1 = today's behaviour approx.) | replace "follow-up only when no text" tests with loop tests: text+tool, tool in step 2, step limit, parallel calls, timeout |
| 4 | **Thinking summaries** (`includeThoughts: true`) + **sources** from grounding. | `GENUI_THOUGHTS`, `GENUI_SOURCES` | "does not stream thought parts" test becomes "streams thought parts as reasoning, never as text" |
| 5 | **Tables** (`render_table`, catalog, server/client validation, fallback). | `GENUI_UI_COMPONENTS=table` | catalog unit tests (valid/invalid/oversize), renderer tests, StubAIProvider gains a scripted table turn; e2e asserts a `table` role |
| 6 | **Charts** (`render_chart` bar/line + "Show table"). | `GENUI_UI_COMPONENTS=table,chart` | same pattern; a11y assertions (`role="img"`, accessible name) |
| 7 | Remove v1 protocol and flags once stable. | — | delete v1 tests |

Rollback: flags off (backend env var, no redeploy of the frontend needed) or redeploy the
previous Cloud Run revision. Messages written by a later step still render on earlier
frontends through `content`.

The e2e stub (`StubAIProvider`) changes from yielding strings to yielding typed events;
keep a "plain text" script so the existing e2e expectations stay valid.

---

## 10. Risks

- **Model compliance:** the model may write markdown tables instead of calling
  `render_table`, or call it for trivial data. Mitigation: prompt guidance with thresholds
  (e.g. ≥ 4 rows or numeric comparison), and markdown tables still render fine.
- **Hallucinated numbers in charts** look more authoritative than prose. Mitigation:
  charts only after a data-bearing tool/search in the same turn? (open question 4).
- **Signature errors (HTTP 400)** if any raw part is dropped while looping — the exact bug
  corgi already had. Mitigation: append raw `Content` untouched; regression test with a
  signature on an empty-text part.
- **Latency:** thought summaries and extra steps add seconds; first visible output gets
  *earlier* (reasoning part opens immediately), but total time goes up for tool turns.
- **Cost:** extra steps re-bill input tokens; thought summaries add output tokens.
  Langfuse already tracks usage per generation — add a per-turn total to watch it.
- **Pre-existing XSS-adjacent risk:** `MarkdownMessage` uses `rehype-raw` without
  sanitization, so model-produced HTML is rendered. More model output types make this
  more relevant; consider `rehype-sanitize` or dropping `rehype-raw` (separate change).
- **Grounding display rules:** Google's terms for Grounding with Google Search may
  require showing the Search Suggestions (`searchEntryPoint`) when grounded results are
  shown. corgi doesn't today. Needs checking regardless of this project.
- **Model id drift:** `gemini-3.5-flash` may already be forwarded to a newer model;
  behaviour of thinking summaries differs between models.

---

## 11. Open questions (for you to decide)

1. **Approach:** A (own protocol, recommended), B (Vercel AI SDK) or C (Interactions API)?
2. **Thinking summaries:** show them at all? Store them in Firestore, or show only live
   and keep just "Thought for Ns"?
3. **Visibility of tools:** keep `save_english_mistake` fully hidden? Show Google Search
   as an activity line every time it's used?
4. **When may the model draw charts:** any time, or only from data obtained by a tool /
   search in the same turn (no charts from model memory)?
5. **Sources and Google's grounding display requirement:** show source chips + the
   `searchEntryPoint` widget (which is Google-provided HTML, needs sandboxing), or check
   the terms first and decide?
6. **Placement of sources:** one `sources` part at the top of the turn (ChatGPT-like) or
   where the search happened in the sequence?
7. **Chart rendering:** hand-written SVG (no dependency, recommended) or a library
   (Recharts, lazy-loaded)?
8. **Schema sharing:** copy the Zod catalog into both packages, or introduce a small
   shared package (the repo has none today)?
9. **Component catalog v1:** table + bar + line only, or also metric cards / pie?
10. **Limits:** OK with `MAX_STEPS = 5`, 90 s turn deadline, ≤ 4 components per message?
11. **Model:** stay on `gemini-3.5-flash` id or move to the current Flash model before
    step 4 (thinking summaries)? Also re-check `gemini-2.5-flash-lite` for titles/suggestions.
12. **Order of work:** do step 0 (SDK swap) first as its own PR, or fold it into step 1?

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
- A2UI: https://github.com/google/A2UI , https://developers.googleblog.com/en/introducing-a2ui-an-open-project-for-agent-driven-interfaces/
