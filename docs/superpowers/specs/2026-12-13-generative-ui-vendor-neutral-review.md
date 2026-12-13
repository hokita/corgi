# Generative UI design — vendor-neutrality review

Date: 2026-12-13
Reviewed: `docs/superpowers/specs/2026-12-12-generative-ui-design.md` at `700b73f`
(line numbers below refer to that version). Code context: `origin/main` @ `1dc11af`.
Result: the design doc has been revised in the same commit as this report.

## Scope

Checked for Gemini/Google assumptions in: the protocol (SSE events), the part model and
stored schema, the agent loop, the render-tool / catalog contract, persistence and
history replay, the UI copy and behaviour, flags and config, tests and the e2e stub,
Langfuse, cost notes, risks and open questions. Also checked the current code for places
where Gemini already leaks out of the provider.

Not covered: whether Gemini is the right provider; pricing comparison between providers;
building or testing a second adapter (the revised doc only maps the contract onto
Anthropic Messages and OpenAI Responses on paper, section 13).

Severity: **MUST** = leaks into the protocol, stored schema, UI, or the core contracts
(loop, catalog, tool registry) that the user wants neutral. **SHOULD** = wording, adapter
detail, observability or tests.

Current external facts used (checked 2026-12-13): Anthropic Messages and OpenAI Responses
both allow text followed by tool calls in one response, end the step on tool calls,
support parallel calls, use JSON Schema for tool input (OpenAI `strict` mode requires
fixed-key objects with `additionalProperties: false`), require one result per call id,
return only reasoning *summaries*, and have opaque per-turn replay data (Anthropic
thinking-block `signature`, OpenAI `reasoning.encrypted_content`). Their web search
returns citations attached to text spans, not as per-step metadata.

## Summary

| | Count |
|---|---|
| MUST | 10 |
| SHOULD | 9 |

The biggest issue is structural: the loop, tool execution, render validation, notices
and suggestions were all placed *inside* `GeminiProvider`, with the loop written in
Gemini terms (`raw model Content`, `functionResponse`, `thinkingConfig`). Most other
findings follow from that. The fix is a provider-neutral `AgentLoop` that talks to a
`ModelAdapter` through neutral step events, plus an opaque, adapter-owned
`ProviderState` for replay data.

## MUST findings

### M1. Agent loop lives in `GeminiProvider` and is written in Gemini terms
- **Where:** §6 L389–401 ("bounded loop in `GeminiProvider`", `generateContent`,
  `thinkingConfig{includeThoughts:true}`, `raw model Content`, `functionResponse parts`);
  §9 step 1 L567 ("Provider yields typed events").
- **Gemini-specific:** the loop contract is Gemini's request/response shape. Limits,
  timeouts, render validation, activity emission, notices and the repetition guard would
  all be re-implemented per provider.
- **Why it matters:** the loop is one of the five things the user wants neutral; a second
  provider would fork the core logic.
- **Change:** new §6.1/§6.2: `AgentLoop` in `backend/src/agent/` + `ModelAdapter` with
  `streamStep(StepRequest) → AsyncIterable<StepEvent>`, capabilities, and
  `generateStructured`. The loop is written over a neutral transcript; repetition guard
  moves to the core. New migration step 0.5 "Neutral seams".

### M2. Current-turn replay is Gemini `Content` with signatures, inside the core
- **Where:** §6 L396–399, §8.4 L551–553, §6 L414–416 ("signature handling becomes one
  rule"), §10 L591–593.
- **Gemini-specific:** thought signatures and `toolCall`/`toolResponse` parts are the core's
  replay mechanism.
- **Why it matters:** every provider has *different* opaque replay data (Anthropic
  thinking signatures, OpenAI encrypted reasoning). Baking Gemini's into the loop means
  the next provider needs loop changes; it also risks the data leaking into parts or
  storage.
- **Change:** `ProviderState = { adapter, data: unknown }` returned on `step.end`, passed
  back unchanged on the next step; held in memory only; never stored, sent to the client,
  or put into a part. Gemini's content of it is described in §12.2. Risk reworded as
  "replay-state errors" with Gemini as the instance.

### M3. `searchEntryPointHtml` in the core part model
- **Where:** §4.1 L230–232 (`sources.searchEntryPointHtml?`).
- **Gemini-specific:** Google-provided HTML for the Search Suggestions widget, in a
  neutral, stored, client-visible type.
- **Why it matters:** puts provider HTML into Firestore and the protocol, and makes the
  frontend render vendor markup by default.
- **Change:** removed from `Part`. Open question 5 now proposes, *if* the terms require
  it, an optional `sources.attribution { provider, html }` set only by an adapter and
  rendered sandboxed — undecided, not in the core type. Gemini mapping drops
  `searchEntryPoint` unless decided otherwise (§12.3).

### M4. `finishReason` (Gemini enum) in the protocol
- **Where:** §4.2 L275 (`message.end { status, finishReason? }`), example L301
  (`"finishReason":"STOP"`), §4.3 L317 (`MAX_TOKENS`).
- **Gemini-specific:** `STOP` / `MAX_TOKENS` are Gemini values; Anthropic uses
  `end_turn`/`max_tokens`/`refusal`/`pause_turn`, OpenAI `status`/`incomplete_details`.
- **Why it matters:** the frontend would start depending on provider values.
- **Change:** `message.end { status, reason? }` with a neutral enum
  (`max_tokens | step_limit | deadline | cancelled | content_filter | error`); the adapter
  maps native values to `step.end.reason` and keeps the raw value for Langfuse only
  (§12.3 holds the Gemini mapping).

### M5. Stored/streamed tool id `google_search`
- **Where:** §4.2 example L288–289, §8.1 L506, §4.1 L257 ("Google Search is compact").
- **Gemini-specific:** a provider product name as the `activity.tool` value, persisted in
  Firestore.
- **Why it matters:** old messages would keep `google_search` after a provider change;
  the frontend may key icons/grouping on it.
- **Change:** `activity.tool` is a corgi tool id from the neutral registry; provider web
  search is always `web_search`. `activity` is defined as "a unit of work: a corgi tool
  call or a provider built-in tool".

### M6. Sources defined by `groundingMetadata`, emitted at step end
- **Where:** §4.1 L230–232 (`queries: string[]` required), L258 ("`sources` comes from
  `groundingMetadata`"), §4.3 L316, §8.2 L532 ("grounding queries").
- **Gemini-specific:** per-step grounding metadata with queries; other providers attach
  citations to text spans and may not report queries.
- **Why it matters:** a required `queries` field cannot always be filled; the
  definition excludes corgi's own tools that return URLs (HN, Anthropic news).
- **Change:** `sources` = deduplicated citations from any search or tool; `queries?`
  optional; core collects `citations` step events and emits one part per step (placement
  still open question 6, reworded for per-span citations).

### M7. Tool registry and catalog typed by the Gemini SDK
- **Where:** §7.2 L456–458 (`z.toJSONSchema` → `parametersJsonSchema` in `@google/genai`);
  current code `backend/src/tools/registry.ts` imports `SchemaType` / `FunctionDeclaration`
  from `@google/generative-ai`; §9 step 0 would carry that over to `@google/genai` types.
- **Gemini-specific:** catalog and tools exported in the Gemini SDK's field/format.
- **Why it matters:** the catalog is a neutral contract; tool definitions should not need
  rewriting per provider.
- **Change:** §6.3 neutral registry `{ name, description, inputSchema (JSON Schema from
  Zod), visibility, label, execute }`, render tools registered the same way; adapters
  convert (`parametersJsonSchema` is now only in §12.4). Step 0 keeps SDK types inside the
  provider; step 0.5 removes them from the registry.

### M8. Catalog argument schema is not portable (keyed records)
- **Where:** §7.1 L433–450 (`rows: Record<string, …>[]`, `data: Record<string, …>[]`,
  optional `?:` fields).
- **Gemini-specific:** relies on free-form map schemas (`additionalProperties` with a
  value schema) and optional properties, which Gemini and non-strict tool calling accept
  but OpenAI strict mode does not.
- **Why it matters:** the catalog and its stored `props` would have to change to support
  another provider, breaking `ui.version` compatibility.
- **Change:** portable JSON Schema subset; column-aligned arrays (`rows: cell[][]`,
  `x.values`, `series[].values`), optional fields as nullable. Stored `ui.props` is a
  normalised corgi component schema, decoupled from the tool-argument encoding. New open
  question 14 lets the user keep keyed records instead.

### M9. Reasoning tied to Gemini `thought: true` parts and summary format
- **Where:** §4.3 L310 (reasoning = `thought: true` parts), §5 L369–371 ("latest bold
  heading … Gemini summaries tend to come as `**Heading**` blocks"), §5 L380 and §8.2
  L528 ("Gemini doesn't return it").
- **Gemini-specific:** the reasoning part's meaning and the UI's "Thinking…" heading
  rule assume Gemini thought summaries; no definition for providers that report
  reasoning without summary text, or no reasoning at all.
- **Why it matters:** stored `reasoning` parts and the visible UI behaviour must not
  depend on one vendor's formatting.
- **Change:** neutral definition (§4.1): reasoning = optional provider-supplied summary;
  `summary` may be empty (then "Thought for Ns", not expandable); no part when the
  provider has no reasoning; raw reasoning is never requested or accepted. UI rule now has
  fallbacks (heading → first line → "Thinking… Ns"). For today's Gemini output the
  visible UI is unchanged, so no as-is/to-be images are needed.

### M10. Render emission defined as Gemini function calling only
- **Where:** §3 sub-decision L208–214 ("function declarations", "function response …
  retry once"); §7.2 L462 ("function response").
- **Gemini-specific:** wording and mechanics are Gemini's; no contract for parallel
  render calls (ordering, one result per call id), no answer for models without tools.
- **Why it matters:** OpenAI/Anthropic require a result for every call id in the next
  request; tool-less models need another emitter.
- **Change:** neutral **render request** `{ component, args, callId }` produced either
  by render tools (default, all three APIs) or by the fenced-block reader for adapters
  with `capabilities.tools === false`. Loop rule: exactly one result per call, in
  emission order. Retry uses the generic tool-result mechanism.

## SHOULD findings

### S1. Approach A described as "on `@google/genai` generateContent"
- **Where:** §3 L170–180. **Change:** A = own protocol + loop with a neutral core; Gemini
  `generateContent` is the first adapter. Stateless wording made provider-neutral.

### S2. Approach B's comparison omits that the AI SDK is multi-provider
- **Where:** §3 L182–192, §11 Q1. **Change:** added as B's main argument; Q1 notes it.
  C reworded: the Interactions API could still be a Gemini *adapter* implementation.

### S3. Suggestions and titles generated inside the Gemini provider
- **Where:** §3 L177 ("suggestion call"), current `GeminiProvider.generateSuggestions`
  (Gemini `responseSchema`) yielded through `chatStream`. **Change:** core services on
  `adapter.generateStructured`; `AIProvider`'s `StreamItem` replaced.

### S4. Flag `GENUI_THOUGHTS` uses Gemini's term
- **Where:** §9 step 4 L570. **Change:** `GENUI_REASONING` (matches the part type).
  `GENUI_SOURCES`, `GENUI_ACTIVITY`, `GENUI_UI_COMPONENTS`, `AGENT_MAX_STEPS` are neutral.

### S5. Langfuse is Gemini-shaped
- **Where:** §1.1 L42 ("records `thoughtsTokenCount`"); code: `GeminiUsageMetadata`,
  span names `gemini-chat`, `gemini-chat-followup`, `gemini-suggestions`. **Change:**
  adapter maps usage to neutral `{ input, output, reasoning, cachedInput }` and owns its
  generation span; core spans neutral. New open question 17 (renaming breaks dashboard
  continuity).

### S6. Tests and the e2e stub at the wrong layer
- **Where:** §9 L569–572, L579–580 (loop and reasoning tests in `GeminiProvider` tests;
  stub "yields typed events"). **Change:** core loop tests against a fake adapter;
  Gemini-specific cases (signatures on empty-text parts, thought filter, googleSearch
  toggle, grounding mapping) stay in adapter tests; e2e uses a `StubModelAdapter` so the
  real loop and render validation run.

### S7. Cost note assumes implicit caching and `includeThoughts`
- **Where:** §6 L418–422. **Change:** neutral wording (provider prompt caching: Gemini
  implicit, OpenAI automatic, Anthropic opt-in; reasoning summaries add output tokens);
  Gemini details in §12.5.

### S8. Gemini facts mixed into the neutral design sections
- **Where:** §2 L120–144, §4.3 table L304–317, §6 loop, §10 risks. **Change:** new
  cross-provider facts table in §2; the Gemini mapping, `thinkingConfig`, signatures,
  grounding mapping, `finishReason` and usage mapping, `parametersJsonSchema`, model ids
  and caching moved to the new §12 "Gemini adapter". §13 maps the contract onto Anthropic
  and OpenAI as a paper check.

### S9. UI copy / "never shown" list names Gemini or Google
- **Where:** §5 L380–383, §11 Q3 ("Google Search"). **Change:** "web search" in Q3;
  "never shown" list in neutral terms (provider replay data); rule that UI copy never
  names a provider except where terms require attribution (Q5).

## Already neutral — keep

- SSE event names `meta`, `message.start`, `part.start` / `part.delta` / `part.end`,
  `suggestions`, `message.end`, `error`; `protocol: 2` opt-in and versioning.
- Ordered parts with `id` + `index`; the `text`, `ui`, `notice` part types; `activity` and
  `reasoning` shapes (only their definitions changed).
- `content` concatenation, `suggestions` as a message field, `schemaVersion`, one doc per
  message, write once per turn, read-old/write-new with no backfill, deny-all rules.
- Whitelist catalog with Zod as source of truth, server-built `fallbackText`, client
  re-validation and fallback rendering, size limits.
- Cancellation via `AbortController` / `req.on('close')`, no resume.
- Loop limits (`MAX_STEPS`, timeouts, deadline, render cap).
- The entire frontend (no Gemini references on `origin/main`), the UI layout in §5.
- Text-only history for earlier turns (works for any provider; also allows switching
  provider mid-conversation).
- All 12 existing open questions (kept; Q1, Q3, Q5, Q6 lightly reworded; Q11 stays
  Gemini-specific because it is adapter configuration).

## New open questions added to the design

13. Timing of the neutral seams (own PR as step 0.5, or folded into step 0/1).
14. Catalog argument shape: portable column-aligned arrays vs keyed records.
15. Proof of neutrality: stub + paper mapping only, or spike a second real adapter.
16. Store a neutral `model` string on assistant messages, or Langfuse only.
17. Langfuse span renaming now vs keeping `gemini-*` names.

## UI impact

No visible UI changes for current Gemini output: same layout, labels ("Searched the
web", "Thought for Ns") and behaviour. Changes only define behaviour for cases Gemini
does not produce today (empty reasoning summary, summaries without `**Heading**`).
So, per the user rule, no as-is/to-be images.

## What this review does not cover

- No runtime check that the neutral contract works with Anthropic or OpenAI; §13 is a
  mapping based on docs (open question 15).
- No check of each provider's terms for citation display (only Google's requirement was
  already an open question).
- Facts marked *verify* in the design (Gemini signatures in earlier turns,
  `parametersJsonSchema` field, model id status, caching) are still unverified.
