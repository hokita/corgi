# Output Modes at Full Expressive Power — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status: approved 2026-12-23 with the recommended option for every decision (D1–D10). Implemented PR by PR in the order of §7.**

**Goal:** Make each output mode show what only it can express: A2UI with its standard catalog (layout containers, inputs, buttons, data binding, actions), OpenUI Lang with its own component library and multi-statement composition, and Tools as the function-calling baseline. Make fallbacks per mode measurable (monitoring only, no retry), and add a repeatable comparison that includes prompt-tuning burden.

**Architecture:** Today all three modes decode into the same five corgi components and render through the same five React cards. To-be: each text mode gets its own vocabulary and renderer. OpenUI blocks are validated on the server by `@openuidev/lang-core` against a curated `@openuidev/react-ui` library schema, stored as one `openui` part (the validated program) and rendered by `@openuidev/react-lang`'s `Renderer`. A2UI blocks are parsed and validated on the server by `@a2ui/agent` against the A2UI v1.0 basic catalog plus corgi's custom components, stored as one `a2ui` part (the validated messages) and rendered by `@a2ui/react` with `@a2ui/web_core`'s basic catalog. Tools stays on corgi's five render tools as the control. Form submits and button actions come back as a visible user message.

**Tech Stack:** Node/Express/TypeScript, zod 4, Gemini `gemini-3.6-flash`, `@openuidev/lang-core` 1.4.1 + `@openuidev/react-lang` 1.4.1 + `@openuidev/react-ui` 0.20.8 (MIT), `@a2ui/agent` 0.4.1 + `@a2ui/web_core` 0.19.0 + `@a2ui/react` 0.17.2 (Apache-2.0), React 19/Vite/Tailwind 4, Vitest, Playwright + Firebase emulators, Cloud Logging log-based metrics.

**Spec:** this file plus `/tmp/corgi-mode-plan/plan.html` (same content with the as-is/to-be images). Evidence: `/tmp/corgi-mode-verify/REPORT.md`, `/tmp/corgi-mode-verify/OPENUI-PROMPT.md`, `/tmp/corgi-mode-verify/OPENUI-SPEC-VS-CORGI.md`, `/tmp/corgi-mode-plan/` (baseline runs, prototypes, prompt measurements). Base: origin/main `766f7f4`.

---

## 0. Summary (plain words)

- **Why the modes look alike:** all three modes can show only the same five things (table, bar/line chart, flowchart/state diagram, sequence diagram, flashcards), drawn by the same five cards. OpenUI and A2UI are only different *spellings* of the same five calls. Confirmed in production by REPORT.md and locally on a fixed 10-prompt set run twice per mode (60 turns): **every reply used 0–2 components, and 65–83 % of them were tables.**
- **What the model then does:** when a question needs something outside the five (links, a form, steps, sections), the model drops UI and writes markdown. In the gloves prompt the text modes wrote markdown lists with links, and Tools wrote a table *without* the links. For "ask me what you need to know first", all three modes wrote a numbered list of questions.
- **The gloves failure** (`15000}]`, a `]` missing in a single 800-char line) is a model slip. The same slip hit **A2UI** on the same prompt in my local run (`3300}]`). Both come from corgi's row shape `rows:[{cells:[…]}]` written inline. This plan does not repair or retry (user decision). It counts fallbacks per mode, and the OpenUI change to short, multi-statement lines removes the 800-char line.
- **To-be, proven with throwaway prototypes using the real libraries:** with OpenUI's own library, the same prompts produced cards with headers, callouts, numbered steps, accordions, radio and checkbox forms, follow-up chips and a sources strip. All 4 parsed cleanly, the longest line was 479 characters, and output was 531–1,005 tokens. With the A2UI basic catalog they produced chip pickers bound to a data model with a submit action, tabs, cards and rows. All 4 were valid, with 10–28 components and 1,240–2,089 output tokens.
- **Prompt-tuning burden (new-service view):** Tools needs no format rules, but its UI vocabulary is only what you build. Both OpenUI (lang-core `generatePrompt`, react-ui's 84-component library) and A2UI (`@a2ui/agent` prompt snippets, an 18-component basic catalog) now generate the format prompt for you. Your own work moves to a short overlay ("when to show UI") plus examples. corgi wrote both formats from scratch: 7 + 8 hand-written rules, 2 of which the parser does not need. A new service should start from the libraries.
- **What you need to decide** (next section): the renderer per mode (recommended: each mode's official renderer), how actions come back (recommended: as a visible user message), links and images (recommended: https links yes, images no for now), A2UI's format (recommended: the SDK's Express format), the size of the OpenUI library subset, Tools as the control, and whether fallbacks raise an alert.

---

## Decisions for the user (recommended option first)

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | Renderer per text mode | **A** each mode's official renderer (react-lang + react-ui; @a2ui/react + basic catalog) · B extend corgi's own cards with new components per mode · C corgi-styled implementations of each library's component API | **A**: only A makes the modes look and behave differently with little code. B keeps one look and repeats today's problem. C is weeks of work. |
| D2 | Where blocks are validated | **A** server first with each library's own parser/validator, client re-validates · B client only | **A**: keeps today's rule that nothing unvalidated is stored or sent. |
| D3 | How form and button actions come back | **A** as a visible user message ("Plan my trip: budget=moderate…") · B hidden structured event the model sees · C display-only in v1 | **A**: honest, stored like any message, needs no new history format. |
| D4 | Links and images | **A** https links yes; no Image/Video/Audio · B images only if the URL came from a tool result this turn · C any https image | **A**: Gemini search gives page URLs, not image URLs, so images would be invented. Images are also an exfiltration channel. |
| D5 | A2UI format and prompt | **A** `@a2ui/agent` Express (generated, ~5.4k tokens) · B `@a2ui/agent` Direct JSON (~10.9k) · C keep a corgi-written compact JSON prompt (~0.7k, hand-tuned) | **A**, measured in R1. Fall back to C only if Express misses the fallback target. |
| D6 | OpenUI library size | **A** curated 38 + 3 custom (~3.6k tokens) · B the full chat library (~15k) · C a minimal 15 | **A** |
| D7 | Tools mode | **A** control: the 5 tools, description fixes only · B add `render_link_list` and `ask_choices` tools | **A**: keeps a stable baseline. B is a separate track if Tools should compete. |
| D8 | Desktop layout | **A** keep the 600 px column · B widen to 840 px for messages with OpenUI/A2UI parts | **A** for now; revisit after the rubric. |
| D9 | Fallback alerting | **A** metrics + dashboard, no alert · B email alert when a mode's 7-day fallback rate > 10 % with ≥ 20 blocks | **A** (single user; check the dashboard weekly). |
| D10 | Pin or follow upstream | **A** exact pins, manual upgrades with an E1 run · B caret ranges | **A**: prompt grammar and SDK APIs change between minor versions. |

---

## Global Constraints

- Default output mode stays `tools`; tools-mode requests stay byte-identical except for the description fixes in Task T1 (pinned by the existing snapshot test, updated once).
- No repair, retry or deterministic bracket fixing for invalid blocks (user decision 2026-12-23). An invalid block keeps today's honest fallback: a notice plus the source as inert code text.
- Every fallback, downgrade and overflow is counted in `genui.turn` (Task M1). Nothing falls back silently.
- `OPENUI_TELEMETRY_DISABLED=1` and `DO_NOT_TRACK=1` are set before every `npm ci`/`npm install` that can pull `@openuidev/*` (CI, Dockerfile, local, the frontend build too). A frontend bundle check fails the build if the bundle contains `posthog` or the OpenUI telemetry endpoint (Task O3).
- Model output is untrusted. Blocks are validated on the server before they are stored or sent. The client renders only server-validated parts and re-validates with the same library.
- Links: only `https:` URLs, `rel="noopener noreferrer"`, `referrerPolicy="no-referrer"`, opened in a new tab, with the domain shown. No `javascript:`, `data:` or `http:` links.
- Images, video and audio components are excluded until D4 says otherwise.
- New frontend libraries are lazy-loaded chunks, loaded only when a message contains such a part.
- Caps: `MAX_BLOCK_BYTES = 96 KiB` (unchanged), OpenUI `MAX_OPENUI_STATEMENTS` raised 32 → 120, A2UI components cap 32 → 120, `MAX_UI_PROPS_BYTES = 64 KiB` (unchanged; one surface or program is one part).
- No code comments; no lint or type suppressions; red/green TDD for every task (user rules).
- Old messages keep rendering. Their stored `ui` parts don't change.

## Review Focus

1. **A form in an older message is submitted again** after the conversation moved on. Expected: only the latest assistant message's surface or program is interactive. Older ones render read-only with "Answered" (Task X1 test `older surfaces are read-only`).
2. **Prompt-injected links** (a search result tells the model to link `javascript:…` or `http://evil/?q=<history>`). Expected: the link is rendered as plain text, the domain is shown, and nothing is fetched (Task O2/A1 test `non-https link becomes text`, X1 test `link policy`).
3. **A block that uses a library component corgi excluded** (e.g. `Image`, `Video`, `Modal`, `EditableTable`, `Query`). Expected: `unknown_component` fallback, counted per mode (O2/A1 tests).
4. **The new renderer chunk fails to load** (stale deploy, offline). Expected: the part's `fallbackText` markdown is shown, as today's `StaleChunkBoundary` does (O3/A2 tests).
5. **History sent to the model** contains a 120-statement program or a 100-component surface. Expected: the model gets the short `fallbackText` summary, not the program (O2/A1 test `historyText uses summary`).

---

## 1. As-is per mode (origin/main 766f7f4)

### 1.1 What the model is given

| | Tools | OpenUI Lang | A2UI |
|---|---|---|---|
| Mechanism | 5 function declarations `render_table/chart/diagram/sequence/flashcards` (zod → JSON Schema → Gemini declaration). Render tools end a step; invalid args go back to the model (max 2 per tool). | A section appended to the system prompt (`ui/formats/openui.ts:106-141`). Render tools removed. | A section appended to the system prompt (`ui/formats/a2ui.ts:166-190`). Render tools removed. |
| Size | 8,867 chars of JSON, **≈2,448 tokens** | 7,063 chars, **1,934 tokens** | 13,600 chars, **3,467 tokens** |
| Hand-written rules | 5 descriptions, about 14 usage sentences (when to use, provenance, "after calling it…") | 7 rules + 1 example. Signatures generated from zod. | 8 rules + 1 example. Catalog JSON Schema generated from zod. |
| Vocabulary | the 5 components | `Stack` + the same 5 | `Column` + the same 5 |
| What each spec offers but corgi does not use | none | multi-statement programs and references, expressions, `$state`, `@` builtins, actions (`@ToAssistant`, `@OpenUrl`), `Query`/`Mutation`, streaming render, **react-ui: 84 components** (cards, callouts, steps, tabs, accordion, forms, follow-ups, sources strip, 9 chart types) | data model and `@path` bindings, `@call` functions (formatting, validation), templated lists, button actions back to the agent, `updateDataModel`, incremental updates, **basic catalog: 18 components and 15 functions** (Text, Image, Icon, Video, AudioPlayer, Row, Column, List, Card, Tabs, Modal, Divider, Button, TextField, CheckBox, ChoicePicker, Slider, DateTimeInput), an official agent SDK (`@a2ui/agent`: prompt snippet, parser, streaming, validation) |

### 1.2 What the renderer can show

`frontend/src/components/ui/UiPartView.tsx` renders exactly five cards (`TableCard`, `ChartCard` bar/line, `DiagramCard` flowchart/state, `SequenceCard`, `FlashcardsCard`), re-validated with `frontend/src/ui/catalog.ts`. Cells are plain text or numbers: no links, images, inputs or buttons. Web-search sources appear only as `SourcesBlock` chips under the reply. On desktop the app is a 600 px column.

**Gap:** what is renderable equals what is prompted. The gap is between *both* and what each format can express (the last row of the table above). That is why the modes cannot differ.

### 1.3 Where the model underuses or misuses each mode (evidence)

Production (REPORT.md, 18 turns since deploy): Tools 5 turns with 0 invalid calls, OpenUI 1 fallback in 7 (gloves, `syntax`), A2UI 0 in 6. Every UI reply had 1–2 components.

Local baseline: the fixed set in §5, 2 runs × 10 prompts × 3 modes = 60 turns, real Gemini through `AgentLoop` with production flags (no web server, no Firestore). Raw data is in `/tmp/corgi-mode-plan/baseline/`.

| Prompt | Tools | OpenUI | A2UI |
|---|---|---|---|
| P01 table (rent) | table / table | table / table | table / table |
| P02 chart (tourists) | table / table (searched, then chose a table, no chart) | bar+table / table+bar | line+table / bar+table |
| P03 gloves (search, links) | table **without links** ×2 | markdown list with 6 links / table | markdown list with 5 links / **FALLBACK `syntax` (`3300}]`)** |
| P04 form ("ask me first") | numbered questions ×2 | numbered questions ×2 | numbered questions ×2 |
| P05 comparison | table ×2 | table ×2 | table ×2 |
| P06 multi-section (OAuth PKCE) | sequence + markdown ×2 | sequence + markdown ×2 | sequence + markdown ×2 |
| P07 news (search) | markdown ×2 | table ×2 | table ×2 |
| P08 how-to | markdown ×2 | flowchart ×2 | markdown ×2 |
| P09 budget KPIs | table ×2 | table ×2 | table ×2 |
| P10 quiz | numbered text ×2 | numbered text ×2 | numbered text ×2 |

| Per mode (20 turns) | Tools | OpenUI | A2UI |
|---|---|---|---|
| Turns with UI | 12 | 15 | 12 |
| Components per turn | 0.60 | 0.85 | 0.70 |
| Distinct kinds used | 2 | 4 | 4 |
| Table share | 83 % | 65 % | 71 % |
| Fallbacks / blocks | 0 (1 invalid render call of 13, self-repaired, P06) | 0 / 15 | **1 / 13** |
| Steps (median) | 2 | 1 | 1 |
| Input tokens (median per turn) | 9,636 | 2,962 | 4,513 |
| Output tokens (median) | 560 | 422 | 518 |
| First UI (median) | 24.0 s | 13.7 s | 16.2 s |
| Total (median) | 30.1 s | 14.7 s | 16.4 s |

Findings:
1. **Missing vocabulary drives the model out of UI** (P03, P04, P08, P10). It is not choosing badly; the catalog has nothing for links, questions, steps or quizzes. Flashcards are reserved for saved mistakes or pasted material.
2. **Table monoculture.** Even the KPI summary (P09) becomes a table.
3. **Bracket slips come from long inline nesting** in both text modes: one 837-char line in production, one 896-char JSON line locally, both inside `{cells:[…]}`.
4. **Text modes omit optional fields** (A2UI: no caption, alignment or y-label; REPORT §4). The prompt says "may be left out", and the model does.
5. **Tools costs one extra round trip per render** (the render call ends a step): 2× latency and about 3× input tokens on UI turns.
6. **Silent paths** (REPORT §1.4): a mislabelled path switch, unrecorded downgrades, wrong fence tags shown as raw code, the 5th component shown as text with `ok:true`, only the first failure code kept, and "Built UI" on an error row. None fired in production; Task M1 fixes all six.

---

## 2. Prompt-tuning burden: what OpenUI or A2UI would cost a NEW service

Question: if you introduced OpenUI Lang or A2UI into a new service, how much system-prompt tuning would each need, compared with plain function calling? corgi is the concrete evidence: it built both formats from scratch with its own prompts and decoders.

### 2.1 Summary table

| | **Tools / function calling (baseline)** | **OpenUI Lang** | **A2UI** |
|---|---|---|---|
| **Out of the box** | Provider API: schema → declaration, JSON args parsed by the API, tool-result loop (free self-repair). No UI library, no renderer. | `lang-core`: tokenizer/parser incl. streaming + `autoClose`, `createLibrary`/`defineComponent` (zod), **`generatePrompt` with syntax rules, signatures, inline mode (prose + ```` ```openui-lang ```` fence), tool/binding/edit sections, examples**. `react-lang`: `Renderer` with streaming, actions, form state. `react-ui`: **84 components** + `openuiChatPromptOptions` (rules, examples). | Spec v1.0 + JSON Schemas, **basic catalog (18 components, 15 functions)** with zod schemas in `web_core`, `MessageProcessor` validation (unknown types, props, references), renderers (React, Lit, Angular, Flutter, SwiftUI), **`@a2ui/agent` 0.4.1: `promptSnippet` generator (Direct JSON or Express DSL), `parseResponse`/`openStream` with validation, `<a2ui>` tag convention.** |
| **You must write and tune** | Component schemas, one description per component (when to use, provenance), and a renderer per component. | An overlay of 2–4 rules (when to show UI, where prose goes, link policy), worked examples for your use cases, the component subset, custom components (`defineComponent` + React), server-side validation wiring, action handling, styling. | An overlay of 2–4 rules, examples, the catalog choice (basic subset and/or a custom catalog JSON + implementations), markdown and icon integration, action handling, styling. |
| **Repair / retry (not built in corgi)** | Free: errors go back as tool results (corgi: 2 tries per tool). | Not provided. Estimate 0.5–1 day plus one extra model step on failure (about 3–8 s and about 3k input tokens). | SDK gives structured errors (`A2uiError.partialResults`) but no retry loop. Estimate 0.5–1 day, same runtime cost. |
| **Initial setup (estimate)** | 0.5–1 day per component set, plus renderers. | With the libraries: **2–3 days**. corgi's from-scratch path was PR #88, 794 non-test lines. | With the SDK: **2–3 days** (the SDK is 0.4.x, so budget for API churn). corgi's from-scratch path was PR #90, 1,257 non-test lines. |
| **Format rules you write** | 0 format rules. About 3 usage sentences per component. | Library path: **2–4**. corgi: 7 + 1 example, of which 2 are unneeded and 2 partly needed (§2.3). | SDK path: **2–4**. corgi: 8 + 1 example, mostly needed only because corgi chose its own envelope (§2.4). |
| **Prompt tokens** | ≈2,448 (corgi's 5 declarations) | corgi: 1,934 (5 components). Library, curated 38 components: **2,988**. Full chat library: 14,939. | corgi: 3,467 (5 components). SDK Express, full basic catalog: **5,436**. SDK Direct JSON: 10,852. A hand-compact spike prompt: 657 (but every line is hand-tuned, see §2.4). |
| **Adding a component later** | Write the schema and description. The declaration is generated. | A library component: add it to the subset; the signature is generated (0 hand-written prompt lines). A custom one: `defineComponent` (zod + React); the signature is generated; write 1 description line, maybe an example. | A basic-catalog component: add it to the subset; the snippet is generated (0 lines). A custom one: a catalog JSON entry + implementation; the snippet is generated; write 1 description line. |

**Conclusion for a new service:** use the libraries, not a hand-built format. Hand-written prompt work then shrinks to a short "when to show UI" overlay plus examples, and adding a standard component costs no prompt work. OpenUI's generator is the more mature and compact of the two: about 3.0k tokens for 38 components, against A2UI Express at about 5.4k for 18. A2UI's SDK is newer (0.4.x) but brings validation and streaming on the agent side. Function calling stays the cheapest format to teach, because the provider does the syntax, but you must build the whole UI vocabulary and renderers yourself.

### 2.2 corgi: what it wrote itself vs what the libraries gave it

| | OpenUI (PR #88) | A2UI (PR #90) |
|---|---|---|
| Used from the library | `lang-core` `createParser` only | nothing at runtime (spec JSON vendored as test fixtures) |
| Written by corgi | prompt builder (rules, example, signature generator `openUISignature`/`describeProps`), pre-scan (depth, statements, references, cycles), `fillNulls`, decode mapping, `Stack` root | prompt builder (rules, example), catalog generator `a2uiCatalog` + static `catalog/v1.json`, zod envelope, decoder (surface, root `Column`, ids, bindings ban, caps) |
| Not used, but available | `generatePrompt`/`library.prompt()` (inline mode), `react-lang` renderer, `react-ui` library | `@a2ui/agent` prompt + parser, `@a2ui/react` renderer, basic catalog |
| Side effect | corgi's pre-scan is **stricter than the spec by accident**: single quotes and `#` comments are rejected (`OPENUI-SPEC-VS-CORGI.md`) | corgi's decoder rejects JSONL (the spec's own wire format) and accepts only a JSON array |

### 2.3 OpenUI rules, rule by rule (supporting evidence; classes from `OPENUI-SPEC-VS-CORGI.md`)

| Rule (current prompt) | Spec or corgi? | If removed, what breaks | Needed? | Tuning implied |
|---|---|---|---|---|
| 1 Prose before/after, none inside | corgi (= library inline mode) | prose after `root` → `unresolved` fallback (pre-scan) | **yes** | low; the library's inline mode says it |
| 2 One statement, one line, no variables | corgi | nothing breaks (parser and corgi accept multi-statement). It *causes* deep 800-char lines | **no: remove** | negative (it is causing errors) |
| 3 Positional args, no `name: value` | spec + parser | `syntax` (type-mismatch, excess-args) | **yes** | low; the library prompt has it |
| 4 `?` optional, `null` to skip | spec (null-skip), corgi (`?` notation) | `missing-required` → `syntax` | **yes** | low; the library prompt has it |
| 5 Value syntax; no expressions, comments, trailing commas | values: spec; bans: corgi | comments and trailing commas: nothing. Expressions: `invalid` (corgi's zod) | **partly** (values yes, bans no) | low |
| 6a One block per reply | corgi | nothing until > 4 components | UX only | low |
| 6b ≤ 4 components | corgi (`MAX_UI_PARTS`) | the 5th is shown as text, silently (fixed in M1) | obsolete in to-be (one program = one part) | none |
| 6c Use a component only when it fits | corgi (library has a similar line) | nothing (UX) | UX | medium: the main lever for "use it more" |
| 7 Don't repeat the data in prose | corgi | nothing (UX) | UX | low |
| Fence `openui-lang` | library convention | another tag is shown as raw markdown, silently (M1 counts it) | yes | none |
| Hand example (Table) | corgi | fewer valid tables (not measured) | yes until replaced by library examples | medium |

### 2.4 A2UI rules, rule by rule (my experiments: `/tmp/corgi-mode-plan/a2ui-rule-experiments.jsonl`, 21 blocks through `a2uiFormat.decode` + validator)

| Rule (current prompt) | Spec or corgi? | If removed / violated (experiment) | Needed? | Tuning implied |
|---|---|---|---|---|
| 1 Prose before/after | corgi | prose inside the fence → `syntax` (invalid JSON) | yes | low |
| 2 Exactly 2 messages, `createSurface` then `updateComponents`, `"version":"1.0"`, our `catalogId` | spec (messages, version); corgi (exactly 2, the fixed id) | no version → `syntax`; basic catalogId → `unknown_component`; only `updateComponents` → `unresolved`; other surfaceId → **ok**; inline components in `createSurface` → **ok** | version, catalogId and order are needed; "exactly 2" and the surfaceId are not | medium; the SDK writes this for you |
| 3 Flat list, `root` is a `Column`, children are ids, ≤ 4, id charset | spec (flat list, `root` id); corgi (`Column` root, ≤ 4, charset) | `main` as root → `unresolved`; `Row` root → `unknown_component`; nested child object → `syntax`; 5 children → `too_many`; `rent-table` id → **ok** | root id: spec. `Column`, ≤ 4 and charset are corgi-only | medium; drop `Column`-only and charset in to-be |
| 4 Props flat on the component object | spec v1.0 | v0.8-style `{"Table":{…}}` → `syntax`; props under `properties` → decoder ok, **validator rejects** | yes | low; the SDK's examples carry it |
| 5 No data model, bindings, functions | corgi (v1 scope) | `@path` → `binding_unsupported`; `updateDataModel` → `unsupported_message` | yes today; **removed in to-be** (bindings are A2UI's main power) | n/a |
| 6 Nullable props may be left out | corgi (`fillNulls`) | explicit nulls → **ok** | no (both work) | none |
| 7 Strict JSON | spec (JSON) | trailing comma, `//` comment, JSONL lines → `syntax` | yes for Direct JSON; the Express format removes it | medium |
| 8 One block, use UI only when it fits, don't repeat data | corgi | nothing (UX) | UX | medium (same lever as OpenUI 6c) |
| Hand example + 3,000-token JSON Schema catalog | corgi | — | yes as long as corgi writes its own prompt | high: the catalog is the bulk of the tokens |

Spike evidence for the cost of hand-tuning: my hand-written compact A2UI prompt (657 tokens) had one wrong line. I gave `Text` heading variants from memory, but v1.0 has only `caption|body`. With that line the surface I checked (P04) was rejected by `@a2ui/web_core`'s validator, and the renderer showed nothing. After fixing that one line and regenerating, 4 of 4 surfaces were valid and rendered. A generated snippet (SDK) cannot drift from the catalog like that.

### 2.5 Tools-mode descriptions (relevant rules)

| Description rule | Enforced? | If removed |
|---|---|---|
| table: "instead of a markdown table when ≥ 4 rows or numbers are compared" | no | UX only (more markdown tables) |
| table: "cells plain text or numbers; units in the label" | partly (zod: cells string or number) | links in cells come out as plain text |
| chart: "only numbers from a tool, search or the user" | **yes** (`missingData` guard → refused) | the guard still refuses, but the model wastes a call |
| diagram/sequence: "≤ 24 nodes", "2–6 participants" | **yes** (zod) | invalid call → retry |
| flashcards: provenance + format | **yes** (guard) | refused |
| all: "after calling it, add at most one sentence" | no | UX (repeated data) |

### 2.6 Indicators: baseline and how to measure going forward

| Indicator | Tools | OpenUI | A2UI | Measured going forward by |
|---|---|---|---|---|
| Prompt size, chars / tokens | 8,867 / ≈2,448 | 7,063 / 1,934 | 13,600 / 3,467 | `npm run mode-eval -- --prompt-sizes` (Task E1) calls Gemini `countTokens` on each mode's generated section. A unit test pins the char size within ±10 %, so growth is a reviewed change. |
| Hand-written format rules | 0 (+ ~14 usage sentences) | 7 + 1 example | 8 + 1 example | Each format keeps its hand-written lines in one exported array (`OVERLAY_RULES`); a test asserts its length, so adding a rule shows in review. |
| Invalid rate | 0 % of render calls in prod (0/5); 1/13 local | 1/7 blocks prod; 0/15 local | 0/6 prod; 1/13 local | Log-based metrics `genui_blocks` and `genui_fallbacks` by `mode` and `code` (Task M1); `toolInvalidCalls / toolRenderCalls` for Tools. |
| Prompt lines changed per new component | 1 description (shared by all modes) | 0 mode-specific (generated) + shared description | 0 mode-specific (generated) + shared description | Count of changed lines in `formats/*` per component PR (PR template checkbox + `git diff --stat`). |
| Files to add a component | **16 files** today (all modes share them: `catalog.ts` ×2, `renderTools.ts`, `openui.ts`, `a2ui.ts`, `genA2uiCatalog.ts`, `blockRenderer.ts`, `parts.ts`, `AIProvider.ts`, `StubModelAdapter.ts`, `registry.ts`, `app.ts`, `api.ts`, `UiPartView.tsx`, the card, `backend.yml`) | to-be, library component: 1 (subset list) | to-be, basic component: 1 (subset list) | Same PR checkbox |

### 2.7 How this plan moves the indicators

| Change | Prompt size | Hand rules | Invalid rate (expected) | Per-component prompt work |
|---|---|---|---|---|
| O1: drop OpenUI rules 2 and the 5-bans | −~60 tokens | 7 → 5 | lower (short lines; hypothesis, measured) | unchanged |
| O2: OpenUI library prompt (38 + 3 custom) | 1,934 → ~3,600 (measured 2,988 + ~600 est.) | 5 → overlay of 4 | ~same (spike 0/4 invalid) | 0 for library components |
| A1: A2UI via SDK Express (15 basic + 5 custom) | 3,467 → ~5,500–6,500 (measured 5,436 for 18 basic; estimate with customs) | 8 → overlay of 4 | unknown; Express is a DSL, so JSON slips go but DSL slips arrive (measured in E2) | 0 for basic components |
| T1: Tools description fixes | +~50 tokens | ~14 → ~15 sentences | unchanged | unchanged |

A wider catalog **raises prompt size** in both text modes (×1.9 for OpenUI, ×1.6–1.9 for A2UI) **but lowers hand-tuning**: the added text is generated. The cost is about 1.7k–3k more input tokens per step. At current usage (one step per text-mode turn) that is small, but it repeats on every step after a search.

---

## 3. To-be per mode

### 3.1 OpenUI Lang: its own library and composition

- **Vocabulary (D6):** a curated subset of `openuiChatLibrary` (root `Card`). Layout: CardHeader, TextContent, MarkDownRenderer, Callout, Separator, Tabs/TabItem, Accordion/AccordionItem, Steps/StepsItem. Data: Table/Col, BarChart, LineChart, PieChart, Series, Slice, TagBlock/Tag, ListBlock/ListItem. Interaction: FollowUpBlock/FollowUpItem, Form, FormControl, Input, TextArea, Select/SelectItem, RadioGroup/RadioItem, CheckBoxGroup/CheckBoxItem, Slider, Button/Buttons. Plus corgi's **Diagram, Sequence, Flashcards** re-declared with `defineComponent` (their existing cards as the React implementation). Excluded: Image/ImageBlock/ImageGallery (D4), Modal, Carousel, EditableTable, Query/Mutation, `$state` writes.
- **Prompt:** `library.prompt({inlineMode:true, toolCalls:false, bindings:false, editMode:false, preamble})` plus a corgi overlay of 4 rules (`OVERLAY_RULES`): (1) answer in chat text, add ONE block only when structure helps; (2) short sentence before the block, nothing after `root`; (3) link only to URLs from this turn's search or tool results; (4) put clickable follow-ups in `FollowUpBlock`, not prose. Two worked examples: a search list with links, and a question form.
- **Composition:** multi-statement, one short statement per line, references (the library's own style). This removes the single long line behind the gloves failure.
- **Actions:** `@ToAssistant("…")` on Buttons and FollowUpItems and form submit → a visible user message (D3). `@OpenUrl` only for https (link policy).
- **Validation:** server-side `lang-core` parser with the library JSON schema (generated at build time from the curated library and checked in, like today's A2UI catalog). Then corgi's checks: no excluded components, https links, caps. Store as one `openui` part `{source, version}` with `fallbackText` (a text summary).
- **Render:** lazy `OpenUiPartView` → `react-lang` `Renderer` with the same library, `isStreaming=false` (progressive rendering is a later option, §10). react-ui CSS is scoped under the part container.

### 3.2 A2UI: standard catalog, data binding, actions

- **Vocabulary:** basic catalog v1.0 minus Video, AudioPlayer, Image and Modal (D4) = Text, Icon, Row, Column, List, Card, Tabs, Divider, Button, TextField, CheckBox, ChoicePicker, Slider, DateTimeInput, plus the 15 functions (`required`, `regex`, `length`, `numeric`, `email`, `formatString`, `formatNumber`, `formatCurrency`, `formatDate`, `pluralize`, `openUrl`, `and`, `or`, `not`, `@index`). Plus a corgi catalog with **Table, Chart, Diagram, Sequence, Flashcards** (existing schemas, existing cards as implementations).
- **Prompt (D5):** `@a2ui/agent` `A2uiGenerator([basic subset, corgi catalog])` → `createProcessor(capabilities, new ExpressFormatFactory())` → `promptSnippet`, plus the same 4-rule overlay and two examples (a form bound to `/form/*` with a submit action, and a card list with links).
- **Powers unique to this mode:** inputs bound to the data model, client-side `checks` (required, email, …), button actions carrying data-model context, Tabs, Row/Column layout, templated `List` over data.
- **Validation:** `processor.parseResponse` on the server (it also handles the `<a2ui>` tags). Then corgi's checks: excluded components, https links, caps (120 components). Store as one `a2ui` part `{messages}` plus `fallbackText`.
- **Render:** lazy `A2uiPartView` → `MessageProcessor([basicCatalog, corgiCatalog])` + `A2uiSurface`. `MarkdownComponentContext` is set to corgi's sanitised `MarkdownMessage`, and the icon font is self-hosted (no Google Fonts request).

### 3.3 Tools: the control (D7)

Keep the five render tools. Fix descriptions only:
- table: "cells cannot hold links; when links matter, list them after the table as markdown links".
- all tools: say that optional fields (caption, units) improve the card.

Tools then measures what plain function calling achieves with a fixed vocabulary.

### 3.4 Handling invalid blocks: monitoring only

- No repair, retry or bracket fixing. The fallback stays as today: notice + inert source.
- Counted per mode and code in `genui.turn` (all codes, not just the first), plus `requestedMode`, `effectiveMode`, `nearMissFences`, `overflow`.
- Cloud Logging log-based metrics (created by a checked-in script the user runs): `genui_turns` (counter, labels `mode`, `effective_mode`), `genui_blocks` and `genui_fallbacks` (distribution by `mode`, from `jsonPayload.blocks`/`fallbacks`), `genui_failure_codes` (counter per code; one log line per failure, event `genui.block_failure`). A dashboard JSON with rate = fallbacks / blocks per mode, 7-day window. Alerting is D9.
- What the user sees is unchanged. The activity row reads "Couldn't build UI" on error (REPORT §1.4.6).

---

## 4. UI images (as-is vs to-be)

As-is: screenshots of the current frontend components (`MessageList` → `AssistantParts` → `UiPartView` and cards, `frontend/src` at 766f7f4). They render the replies recorded in the local baseline run, in a local harness page with the app's 600 px column. Production login was not used. To-be: throwaway prototypes rendering the **real** `@openuidev/react-ui` and `@a2ui/react` libraries. The content came from Gemini `gemini-3.6-flash` with the to-be prompts (OpenUI: library subset prompt; A2UI: a hand-compact basic-catalog prompt, not yet the SDK snippet). Tools to-be = as-is (control). Phone 390 px; desktop 1280 px viewport, centre crop of the app column. All images: `/tmp/corgi-mode-plan/img/`, shown side by side in `plan.html` §4.

Prompts shown: P03 gloves (search, links), P04 form, P06 multi-section, P09 KPIs.


Phone (390 px) images in the repo; desktop images are in plan.html and `/tmp/corgi-mode-plan/img/`:

| Prompt | Tools as-is (= to-be) | OpenUI as-is | OpenUI to-be | A2UI as-is | A2UI to-be |
|---|---|---|---|---|---|
| P03-gloves | ![](../screenshots/mode-expressiveness/asis-P03-gloves-tools-phone.webp) | ![](../screenshots/mode-expressiveness/asis-P03-gloves-openui-phone.webp) | ![](../screenshots/mode-expressiveness/tobe-P03-gloves-openui-phone.webp) | ![](../screenshots/mode-expressiveness/asis-P03-gloves-a2ui-phone.webp) | ![](../screenshots/mode-expressiveness/tobe-P03-gloves-a2ui-phone.webp) |
| P04-form | ![](../screenshots/mode-expressiveness/asis-P04-form-tools-phone.webp) | ![](../screenshots/mode-expressiveness/asis-P04-form-openui-phone.webp) | ![](../screenshots/mode-expressiveness/tobe-P04-form-openui-phone.webp) | ![](../screenshots/mode-expressiveness/asis-P04-form-a2ui-phone.webp) | ![](../screenshots/mode-expressiveness/tobe-P04-form-a2ui-phone.webp) |
| P06-multisection | ![](../screenshots/mode-expressiveness/asis-P06-multisection-tools-phone.webp) | ![](../screenshots/mode-expressiveness/asis-P06-multisection-openui-phone.webp) | ![](../screenshots/mode-expressiveness/tobe-P06-multisection-openui-phone.webp) | ![](../screenshots/mode-expressiveness/asis-P06-multisection-a2ui-phone.webp) | ![](../screenshots/mode-expressiveness/tobe-P06-multisection-a2ui-phone.webp) |
| P09-kpi | ![](../screenshots/mode-expressiveness/asis-P09-kpi-tools-phone.webp) | ![](../screenshots/mode-expressiveness/asis-P09-kpi-openui-phone.webp) | ![](../screenshots/mode-expressiveness/tobe-P09-kpi-openui-phone.webp) | ![](../screenshots/mode-expressiveness/asis-P09-kpi-a2ui-phone.webp) | ![](../screenshots/mode-expressiveness/tobe-P09-kpi-a2ui-phone.webp) |

---

## 5. Comparison method

**Fixed prompt set** (`backend/src/eval/modePrompts.json`, Task E1), run on all three modes with production flags:

| id | category | prompt |
|---|---|---|
| P01 | table | Compare the average monthly rent of a one-bedroom apartment in Tokyo, Osaka and Fukuoka. |
| P02 | chart | Show Japan's annual inbound tourist numbers from 2015 to 2024. |
| P03 | web search, list with links | Search the web and list men's gloves sold on Rakuten Ichiba, with prices and links. |
| P04 | form / inputs | I want to plan a 3-day trip to Kyoto. Ask me what you need to know first (budget, interests, pace). |
| P05 | comparison | Compare the iPhone 17 and the Pixel 10 for someone who mostly takes photos and wants long battery life. |
| P06 | multi-section | Explain how the OAuth 2.0 authorization code flow with PKCE works, step by step, and when to use it. |
| P07 | web-search answer | Search the web: what are the most important AI announcements this week? |
| P08 | steps | How do I set up a Python virtual environment on a Mac and install requests? Keep it practical. |
| P09 | dashboard / KPIs | My monthly budget: rent 98000, food 52000, transport 12000, utilities 15000, savings 40000, fun 20000 (JPY). Summarize it and point out what stands out. |
| P10 | study / interactive | Quiz me on 5 common English phrasal verbs with 'get'. |

**Runs:** 3 runs per prompt per mode (90 turns, about 25 minutes, about 0.5M input tokens), through `AgentLoop` with the real adapter and no Firestore. Production-sample cross-check: weekly from the log-based metrics.

**Measured per turn** (written to JSONL): success (block or call rendered), fallback and codes, components and distinct component kinds, interactive elements (inputs, buttons, follow-ups), links rendered, steps, input/output/reasoning tokens, first-UI and total ms, longest block line. **Per mode:** the medians and rates in §1.3, plus the §2.6 tuning indicators.

**Visual rubric** (1–5 each, scored blind by the user on the screenshot grid E1 produces at 390 px):
1. **Fit:** the components suit the content.
2. **Readability at 390 px.**
3. **Completeness:** nothing the prompt asked for is lost (links, all items).
4. **Actionability:** the user can answer or act where the prompt invites it.
5. **Polish:** consistent with corgi, nothing broken.

**Baseline (now)** and **targets** for the text modes after rollout:

| Metric | Baseline Tools / OpenUI / A2UI | Target (OpenUI, A2UI) |
|---|---|---|
| Fallback rate (blocks) | 0 % / 0–14 % / 0–8 % | ≤ 5 % over the fixed set and over 30 prod days |
| UI turns on the UI-suited prompts (all except P10) | 67 % / 83 % / 67 % | ≥ 90 % |
| Distinct content kinds per UI answer (median; role table in `contentKinds.ts`: a form counts once, follow-ups, links and layout never count, a chart that repeats a table counts as the table; decisions 11, 12, 15, 16) | 1 / 1 / 1 | ≥ 2 (was ≥ 3) |
| Table share of components | 83 / 65 / 71 % | ≤ 40 % |
| P04 shows inputs | 0 / 0 / 0 of 2 | ≥ 2 of 3 runs |
| P03 shows links inside UI | 0 / 0 / 0 | ≥ 2 of 3 runs |
| Median total latency | 30 s / 15 s / 16 s | ≤ 20 s |
| Format prompt tokens (Gemini `countTokens`; decision 9) | 2.4k / 1.9k / 3.5k | ≤ 4k (OpenUI), ≤ 7k (A2UI) |
| Rubric mean | to be scored on the as-is grid first | ≥ +1.0 over the same mode's baseline |

Tools is the control: its numbers should stay within noise.

**Decision 9 (user, 2026-12-24):** the token targets mean the format prompt only, counted with Gemini `countTokens`. The whole-step input (system prompt, format prompt, history, search results) is still reported, as information, not as a target.

**Decision 16 (user, 2026-12-25):** keep T-A's table-and-chart example, but reword it so a chart goes with a table only when it shows something the table doesn't (a trend, shares of a whole) (PR-T3). In the metric, a chart that only repeats the same table's numbers counts as the same kind; the exact rule is in `docs/superpowers/eval/README.md` and `contentKinds.test.ts`.

**Decision 15 (user, 2026-12-25):** after an independent audit of the content-kind metric: keep both modes live, fix the count, remove the duplicate follow-up UI (keep corgi's suggestion chips, drop OpenUI's FollowUpBlock; PR-FU), and re-measure honestly (R1d, all three modes, same method). The count is an allow-list role table that classifies every component of every mode and fails CI for an unclassified one; a form and its inputs and submit are one kind; follow-ups never count; the summarizer fails on an OpenUI program that does not parse instead of scoring it 0 (PR-K1).

**Decision 13 (user, 2026-12-24):** one more small polish round (P-O for OpenUI, P-A for A2UI), then rerun as R1c with the R1b method (3 runs × 10 prompts × 3 modes, decisions 9–12), and switch on only a mode that reaches the +1.0 rubric gain. P-O: commands in Steps shown as code, a table in a Card fits 390 px where possible, short radio options. P-A: link buttons that look tappable, and a check for a Text whose whole value is a quoted `$name` inside a template (rewritten to the binding when the name is in the item scope, otherwise an invalid block; monitoring only, no retry). The A2UI format prompt stays ≤ 7k tokens.

**Decision 12 (user, 2026-12-24):** the content-kind target is a median of ≥ 2 content kinds per UI answer (was ≥ 3), with FollowUpBlock still not counted. The prompts do not ask for a third kind. On R1b both OpenUI and A2UI have a median of 2, so both pass this target and miss only the rubric (OpenUI +0.94, A2UI +0.70).

**Decision 11 (user, 2026-12-24):** a FollowUpBlock is navigation, like Tools' follow-up chips, so it is not a content kind and not a content component. `medianContentKinds` and `contentTableShare` leave it out; `medianContentKindsWithFollowUps` and `contentTableShareWithFollowUps` keep it, for information. On the R1 records OpenUI's median falls from 3 to 2 and its table share rises from 13 % to 19 %; no other mode changes.

**Decision 10 (user, 2026-12-24):** the rubric is scored by the implementer with the method R1 used (per prompt, per mode, on the 390 px grid), in R1 and in the rerun. The user does not score blind.

---

## 6. File structure

| File | Responsibility |
|---|---|
| `backend/src/core/turnMetrics.ts` (modify) | `requestedMode`, `effectiveMode`, all failure codes, `overflow`, `nearMissFences`, `genui.block_failure` lines |
| `backend/src/core/blockExtractor.ts` (modify) | near-miss fence detection (```` ```openui ````, ```` ```json ```` holding `createSurface`, `<a2ui>`) |
| `backend/src/core/activities.ts` (modify) | error label "Couldn't build UI" |
| `scripts/genui-metrics.sh` (new), `docs/monitoring/genui-dashboard.json` (new) | log-based metrics + dashboard (the user runs it) |
| `backend/src/eval/modePrompts.json`, `backend/src/eval/runModeEval.ts`, `backend/src/eval/summarize.ts` (new) | fixed-set runner, JSONL, summary, prompt sizes |
| `frontend/src/eval/EvalGrid.tsx` + `frontend/eval.html` (new, dev-only entry) | screenshot grid of eval replies for the rubric |
| `backend/src/ui/formats/openui.ts` (modify) | O1 prompt rules; O2 library mode |
| `backend/src/ui/formats/openuiLibrary.ts` (new) | curated subset list, custom components, generated schema loader |
| `backend/src/scripts/genOpenuiLibrarySchema.ts` (new), `backend/src/ui/formats/openui-library.schema.json` (generated, checked in) | build-time library JSON schema |
| `backend/src/ui/formats/a2uiAgent.ts` (new) | SDK generator/processor, corgi catalog, overlay |
| `backend/src/ui/formats/links.ts` (new) | `safeHttpsUrl(url): string \| undefined` shared link policy |
| `backend/src/core/blockRenderer.ts`, `parts.ts`, `AIProvider.ts` (modify) | `openui` and `a2ui` part kinds, `fallbackText` summaries |
| `backend/src/routes/conversations.ts`, `models/api.ts` (modify) | `SendMessageRequest.action` |
| `frontend/src/components/genui/OpenUiPartView.tsx`, `A2uiPartView.tsx`, `actions.ts` (new) | renderers, action → message |
| `frontend/src/components/AssistantParts.tsx`, `frontend/src/api.ts`, `pages/ChatPage.tsx` (modify) | dispatch new parts, send actions |
| `.github/scripts/bundle-telemetry.test.mjs` (new) | fail if the bundle contains telemetry endpoints |

## 7. PR breakdown (in order)

| PR | Content | Flag | Depends on |
|---|---|---|---|
| **PR-M1** | Monitoring and honest labels: Task M1 + log metrics script | none (always on) | — |
| **PR-E1** | Eval harness + baseline run committed as JSON summary | none (dev script) | M1 |
| **PR-O1** | OpenUI prompt: multi-statement, drop unneeded bans, align pre-scan with lang-core (single quotes, comments) | none (prompt change, measured with E1) | E1 |
| **PR-T1** | Tools description fixes | none | E1 |
| **PR-X1** | Shared action and link plumbing (`SendMessageRequest.action`, `safeHttpsUrl`, read-only older surfaces) | none | M1 |
| **PR-O2** | OpenUI library mode, backend | `GENUI_OPENUI_LIBRARY=chat` (off in prod) | O1, X1 |
| **PR-O3** | OpenUI library mode, frontend + telemetry bundle check | `VITE_GENUI_OPENUI_LIBRARY` | O2 |
| **PR-A1** | A2UI SDK + basic catalog, backend | `GENUI_A2UI_CATALOG=basic` | X1 |
| **PR-A2** | A2UI frontend | `VITE_GENUI_A2UI_CATALOG` | A1 |
| **PR-R1** | Run E1 on staging flags, compare with the baseline, enable in prod if the targets in §5 hold | env only | O3, A2 |

---

### Task M1: Honest metrics for every fallback path (PR-M1)

**Files:** Modify `backend/src/core/turnMetrics.ts`, `blockExtractor.ts`, `blockRenderer.ts`, `activities.ts`, `AgentLoop.ts`, `routes/conversations.ts`. Create `scripts/genui-metrics.sh`, `docs/monitoring/genui-dashboard.json`. Tests: `turnMetrics.test.ts`, `blockExtractor.test.ts`, `AgentLoop.textMode.test.ts`, `routes/conversations.test.ts`, `activities.test.ts`.

**Interfaces:**
- Produces: `new TurnMetrics(requested: OutputMode, effective: OutputMode, now?)`; the `genui.turn` line gains `requestedMode`, `effectiveMode`, `failureCodes: DecodeErrorCode[]` (all, in order), `overflow: number`, `nearMissFences: number`; a new line `{"event":"genui.block_failure", mode, code}` per failure; `BlockEvent` gains `{type:'near_miss'; tag: string}`; `AgentLoop.textFormat()` returns `{format, effective}`.

- [ ] **Step 1: Failing tests**
  - `turnMetrics`: `line has requestedMode and effectiveMode`; `records every failure code of a block` (two invalid components → `['invalid','invalid']`); `overflow counts components past MAX_UI_PARTS`; `emits one genui.block_failure line per failure`.
  - `blockExtractor`: `reports near_miss for a "```openui" fence`; `reports near_miss for "```json" whose body contains "createSurface"`; `still passes the near-miss block through as text`.
  - `AgentLoop.textMode`: `openui requested without maxSteps → effectiveMode tools, badge mode tools`; `fifth component counts overflow`.
  - `routes`: `disabled mode requested → stored outputMode tools and requestedMode logged as openui`; `assistant message outputMode is the effective mode`.
  - `activities`: `failed ui_block ends with label "Couldn't build UI"`.
- [ ] **Step 2: Run** `cd backend && npx vitest run src/core src/routes` → the new tests FAIL.
- [ ] **Step 3: Implement.** The effective mode is decided once in `chatStream` and passed to metrics, storage and the stream. Near-miss detection is a line regex on fence openers only (`^```(openui|openui-lang\S+|a2ui\S+|json)\s*$`); for `json` it checks the body for `"createSurface"` when the fence closes.
- [ ] **Step 4: `scripts/genui-metrics.sh`** wraps `gcloud logging metrics create` for `genui_turns`, `genui_blocks`, `genui_fallbacks` (distribution on `jsonPayload.fallbacks`), `genui_block_failures` (filter `jsonPayload.event="genui.block_failure"`, labels `mode`, `code`), with `--project` required as an argument. Test: `.github/scripts/genui-metrics.test.mjs` asserts the four metric names and filters in the script text.
- [ ] **Step 5: Run** backend tests, lint and typecheck → PASS. Commit `feat(genui): count every fallback, downgrade and overflow per mode`.

### Task E1: Mode eval harness (PR-E1)

**Files:** Create `backend/src/eval/modePrompts.json` (the §5 set, verbatim), `runModeEval.ts`, `summarize.ts`, `summarize.test.ts`; `backend/package.json` script `"mode-eval": "tsx --env-file=.env src/eval/runModeEval.ts"`. Create `frontend/eval.html`, `frontend/src/eval/EvalGrid.tsx` (+ test).

**Interfaces:**
- Produces: `runModeEval({prompts, modes, runs, outDir}): Promise<void>` writes `<id>.<mode>.<run>.json` = `{id, mode, run, metrics, items}`; `summarize(records: EvalRecord[]): ModeSummary[]` with `{mode, turns, uiTurns, componentsPerTurn, distinctKinds, tableShare, fallbacks, blocks, invalidCalls, medianSteps, medianInputTokens, medianOutputTokens, medianFirstUiMs, medianTotalMs, interactiveTurns, linkTurns}`; `--prompt-sizes` prints `{mode, chars, tokens}` via `countTokens`.

- [ ] **Step 1: Failing test** `summarize.test.ts`: from three fixture records (one table turn, one fallback, one text) → `uiTurns 1`, `fallbacks 1`, `tableShare 1`, `distinctKinds ['table']`, medians as given.
- [ ] **Step 2: Run** `npx vitest run src/eval` → FAIL.
- [ ] **Step 3: Implement** `summarize`, then `runModeEval` (the prototype at `/tmp/claude-…/harness/run.mts` is the reference: real `GeminiAdapter`, `agentLoopOptions(true)`, a stub `executeFn`, metrics captured per mode). The runner unsets the Langfuse keys and reads `GEMINI_API_KEY` only.
- [ ] **Step 4:** `EvalGrid` test: `renders one column per mode with MessageList for each record`. The grid reuses `MessageList` (same as the harness used for the as-is images).
- [ ] **Step 5:** Run the baseline (3 runs) and commit `docs/superpowers/eval/2026-12-baseline-summary.json` (summary only, no reply text). Commit.

### Task O1: OpenUI prompt matches the spec (PR-O1)

**Files:** Modify `backend/src/ui/formats/openui.ts`, `openui.test.ts`, fixtures.

- [ ] **Step 1: Failing tests:** `prompt does not contain "one line" or "Do not define other variables"`; `prompt example uses references across lines`; `rule list length is 5 (OVERLAY_RULES)`; `pre-scan accepts single-quoted strings`; `pre-scan ignores "# comment" and "// comment" lines`; `fixture gloves-multistatement.txt decodes to a table`; `the old one-line gloves block still fails with syntax` (honest fallback, no repair).
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implement: rewrite the example as 4 lines (`root = Stack([t])`, `t = Table(…, cols, rows, …)`, `cols = [...]`, `rows = [...]`), drop rule 2, drop the comment and trailing-comma bans, export `OVERLAY_RULES`. Make the scanner skip `'…'` strings and comment lines. **Step 4:** Run → PASS. **Step 5:** Run E1 for openui only (3 runs) and record `longest block line` and fallbacks in the PR body. Commit.

### Task T1: Tools descriptions (PR-T1)

**Files:** Modify `backend/src/core/renderTools.ts` (+ test), update the tools-mode request snapshot once.

- [ ] Steps: failing test `render_table description mentions that cells cannot hold links` → implement the two sentences of §3.3 → snapshot updated deliberately → E1 tools run → commit.

### Task X1: Actions, links, read-only history (PR-X1)

**Files:** Create `backend/src/ui/formats/links.ts` (+ test), `frontend/src/components/genui/actions.ts` (+ test). Modify `models/api.ts`, `routes/conversations.ts` (+ test), `frontend/src/api.ts`, `pages/ChatPage.tsx` (+ tests).

**Interfaces:**
- Produces: `safeHttpsUrl(value: unknown): string | undefined`; `SendMessageRequest.action?: {source: 'openui'|'a2ui'; name: string; values: Record<string, string|number|boolean|string[]>}` (≤ 4 KiB JSON); the server turns it into the user message text `"<name>: key=value, …"` (stored and shown as a normal user bubble) and passes the same text to the model; `formatActionMessage(action): string`; frontend `sendAction(action)` on `ChatPage`; `isInteractive(messageId, messages): boolean` (true only for the last assistant message).

- [ ] **Step 1: Failing tests:** `safeHttpsUrl keeps https, drops http, javascript:, data:, protocol-relative`; `action becomes a visible user message "Plan my trip: budget=moderate, pace=relaxed"`; `action over 4 KiB → 400`; `older surfaces are read-only` (`isInteractive` false for any assistant message that has a later user message); `link policy: rendered link has rel noopener noreferrer and referrerPolicy no-referrer`.
- [ ] **Steps 2–5:** run → implement → run → commit.

### Task O2: OpenUI library mode, backend (PR-O2)

**Files:** Create `backend/src/ui/formats/openuiLibrary.ts`, `backend/src/scripts/genOpenuiLibrarySchema.ts`, `backend/src/ui/formats/openui-library.schema.json` (generated) and `openui-library.prompt.txt` (generated), tests and fixtures. Modify `openui.ts`, `blockRenderer.ts`, `parts.ts`, `AIProvider.ts`, `app.ts`, `StubModelAdapter.ts` (`/openui-card`, `/openui-form`, `/openui-image`), `package.json` (pin `@openuidev/lang-core` 1.4.1; `react-lang` and `react-ui` are devDependencies for the generator only).

**Interfaces:**
- Produces: `OPENUI_LIBRARY_COMPONENTS: readonly string[]` (the 38 of §3.1 + `Diagram`, `Sequence`, `Flashcards`); `openUILibraryFormat: OutputFormat` with `fence 'openui-lang'`, `prompt()` = the generated library prompt text + `OVERLAY_RULES` (4) + 2 examples; `decode()` → `{ok:true, items:[{component:'openui', args:{source}}]}`; `UiItem` gains `{component:'openui'; props:{source: string; version: 1}}`; `openUISummary(source): string` (text content, ≤ 2,000 chars) used as `fallbackText`.
- The generator imports the curated components from `@openuidev/react-ui/genui-lib` plus corgi's three via `defineComponent`, and writes the schema and prompt files. A unit test asserts that the checked-in files equal the generator output.

- [ ] **Step 1: Failing tests:** `prompt is the generated library prompt plus 4 overlay rules and contains no "ENTIRE response"`; `fixtures card-form.txt, card-steps.txt, card-sources.txt decode ok`; `Image(...) → unknown_component`; `Modal(...) → unknown_component`; `Button with @OpenUrl("http://x") → invalid (link policy)`; `121 statements → too_many`; `historyText uses summary`; `checked-in schema equals generator output`.
- [ ] **Step 2: Run** → FAIL. **Step 3:** Implement, reusing the existing pre-scan (depth, statements, cycles; statements cap 120). **Step 4:** Run → PASS. **Step 5:** Measure prompt size with E1 `--prompt-sizes`; it must be ≤ 4,000 tokens. Commit.

### Task O3: OpenUI renderer, frontend (PR-O3)

**Files:** Create `frontend/src/components/genui/OpenUiPartView.tsx` (+ test), `.github/scripts/bundle-telemetry.test.mjs`. Modify `AssistantParts.tsx`, `frontend/package.json` (`@openuidev/react-lang` 1.4.1, `@openuidev/react-ui` 0.20.8, `zustand` ^4.5.5, exact pins), `.github/workflows/frontend.yml` and `ci.yml` (telemetry env before `npm ci`).

- [ ] **Step 1: Failing tests:** `renders a Card program from a part`; `FollowUpItem click calls sendAction with its text`; `Form submit sends field values`; `not interactive when isInteractive is false`; `chunk load failure shows fallbackText`; `bundle contains no "posthog" or "openui.com/telemetry"` (on `vite build` output).
- [ ] **Steps 2–5:** run → implement (lazy import; react-ui CSS imported inside the lazy chunk and scoped by a container class) → run → commit. Record the chunk size in the PR body.

### Task A1: A2UI with the SDK and basic catalog, backend (PR-A1)

**Files:** Create `backend/src/ui/formats/a2uiAgent.ts` (+ test, fixtures), `backend/src/ui/formats/corgi-a2ui-catalog.json` (generated from zod, like today). Modify `a2ui.ts` (choose by flag), `blockRenderer.ts`, `parts.ts`, `AIProvider.ts`, `app.ts`, `StubModelAdapter.ts` (`/a2ui-form`, `/a2ui-tabs`), `package.json` (`@a2ui/agent` 0.4.1, `@a2ui/web_core` 0.19.0, exact).

**Interfaces:**
- Produces: `A2UI_BASIC_COMPONENTS` (the 14 of §3.2); `a2uiAgentFormat: OutputFormat` with `fence` = `<a2ui>` tags (the extractor gains tag support: `BlockExtractor` accepts `{open:'<a2ui>', close:'</a2ui>'}`), `prompt()` = `processor.promptSnippet` + `OVERLAY_RULES` (4) + 2 examples; `decode()` uses `processor.parseResponse` and returns `{component:'a2ui', args:{messages}}`; `a2uiSummary(messages): string`.

- [ ] **Step 1: Failing tests:** `prompt contains the SDK snippet and 4 overlay rules`; `express fixture form-binding.txt → ok with updateDataModel and a Button action`; `Image → unknown_component`; `Video → unknown_component`; `Text with markdown link http:// → invalid (link policy)`; `121 components → too_many`; `<a2ui> block wrapped in a code fence still parses` (SDK behaviour); `historyText uses summary`; `checked-in corgi catalog equals generator output`.
- [ ] **Steps 2–5:** run → implement → run → measure prompt size (must be ≤ 7,000 tokens) → commit.

**D2 deviation approved by user 2026-12-24; revisit when upstream a2ui PR #4884 / issue #4629 ships.** `@a2ui/web_core` 0.19.0's validator does not work with corgi's dependencies: it reads zod 3's `error.errors` under zod 4, misses children in a catalog loaded from JSON, and rejects compiled `checks`. So A1 uses the SDK only to build the prompt (Express) and to compile replies (`ExpressCompiler`). corgi's own validator (`a2uiSurface.ts`: root reachability, known components, required props, ids/refs, the link policy) checks every surface on the server. Form checks (`required`, `email`, and the other check functions) are left out of the catalog and the prompt, so the frontend renderer on web_core 0.19.0 never receives them. Invalid blocks are logged as invalid blocks for monitoring only, with no repair and no retry. Generated catalog: `a2ui-agent-catalog.json` (`gen:a2ui-agent-catalog`). The flag is `GENUI_A2UI_CATALOG=basic`.

**Decision 7 (user, 2026-12-24): corgi renders A2UI with its own React views.** The local render check of A1 found two bugs in the stock renderer (`@a2ui/react` 0.17.2 + `@a2ui/web_core` 0.19.0, reproduced with the stock basic catalog): template children `{path, componentId}` reach `List` unexpanded and render nothing, and clicking a `Button` with an event action throws `props.action is not a function`, so no action reaches the handler. A1 ships backend-only behind its flag. A2 renders the 14 check-free basic components with corgi's own React views on top of web_core's `MessageProcessor` and data model, and does not use the stock `@a2ui/react` components. Its first failing tests cover template expansion and button actions, plus a table-driven test over every component in the prompt catalog. The renderer stays lazy-loaded and out of the precache, like O3. This replaces D1 option A for A2UI.

### Task A2: A2UI renderer, frontend (PR-A2)

**Files:** Create `frontend/src/components/genui/A2uiPartView.tsx` (+ test), `frontend/public/fonts/material-symbols-outlined.woff2` (self-hosted, Apache-2.0). Modify `AssistantParts.tsx`, `frontend/package.json` (`@a2ui/react` 0.17.2, `@a2ui/web_core` 0.19.0).

- [ ] **Step 1: Failing tests:** `renders a surface from stored messages`; `Text markdown goes through MarkdownMessage (sanitised)`; `Button action sends the data-model context via sendAction`; `ChoicePicker selection updates the bound path`; `read-only when not interactive`; `chunk load failure shows fallbackText`; `no request to fonts.googleapis.com`.
- [ ] **Steps 2–5:** run → implement → run → commit.

**As built (decision 7, 2026-12-24):** corgi's own views on web_core's `MessageProcessor`, `DataModel` and `DataContext`; no `@a2ui/react`, no Lit. Files: `frontend/src/components/genui/A2uiPartView.tsx` (eager, flag `VITE_GENUI_A2UI_CATALOG=basic`), `genui/a2ui/A2uiSurfaceView.tsx` (lazy, built under `assets/a2ui/`, not precached), `genui/a2ui/{catalog,functions,surface}.ts`, `genui/a2ui/views/*`, and `frontend/src/ui/a2ui-agent-catalog.json` (byte-identical copy of the backend file, checked by a backend test). Deviations from the steps above: icons are FontAwesome solid icons mapped from the 59 catalog names (no icon font at all, so no Google Fonts request and no font file); the 5 corgi components render through the existing lazy `UiPartView`, so their cards and validators stay in the tool-mode chunk; button `userMessage` (else the event name) is the visible action message; old surfaces are read-only and show Answered, as in O3.

**P-A as built (decision 13, 2026-12-24):** a Button whose action opens a URL is drawn as a bordered blue link with an outward arrow, whatever variant the model chose (`views/Button.tsx`); answer buttons are unchanged. On a read-only surface (an older answer) an https openUrl link still opens, since it only navigates; inputs and every other action stay disabled. In decode, `a2ui/quotedBindings.ts` turns a template Text whose whole value is a quoted `"$name"` into `{"@path": name}` when the template items have that field, and makes the block invalid (fallback, counted in the metrics, no retry) when they don't; Texts outside templates are untouched. On the R1b records it changes only P07 run 1, which showed `$summary` on every item. The format prompt is unchanged (6,513 tokens). Screenshots in `images/2026-12-24-genui-p-a/`.

### Task R1: Compare and enable (PR-R1)

- [ ] Run E1 (3 runs × 10 prompts × 3 modes) with both library flags on, plus the rubric grid.
- [ ] Write `docs/superpowers/eval/2026-12-after-summary.json` and a short comparison against the baseline and the §5 targets.
- [ ] If the targets hold, set `GENUI_OPENUI_LIBRARY=chat`, `GENUI_A2UI_CATALOG=basic` and the frontend flags in `backend.yml`/`frontend.yml`. If they don't, ship nothing and report which target missed.

**R1 result (2026-12-24, PR #105):** not all targets held; no flags changed. Results in `/tmp/corgi-mode-plan/R1-RESULTS.md`.

**Decision 8 (user, 2026-12-24):** one tuning round, then rerun R1, and switch on only the modes that pass. The round is small PRs, each TDD with as-is/to-be screenshots at 390 px and desktop:
- **T-O:** map the OpenUI `react-ui` theme to corgi's type scale and colours (text size as in corgi's Markdown, ListBlock spacing), make a table inside Tabs scroll horizontally instead of clipping, and fix the washed-out PieChart fill. The renderer stays lazy and out of the precache.
- **T-A:** A2UI prompt examples: one pairs a table with a chart or a short list for comparisons; one shows steps for P08-style how-to answers (a numbered List or Column of Cards). The format prompt stays ≤ 7k tokens, and the PR reports the count.
- **T-O as built:** `frontend/src/components/genui/openui/theme.css` (scoped to `.corgi-openui`, imported by the lazy `OpenUiProgram`): corgi's font, type scale and colours on react-ui's variables, light colour scheme, font-variation reset so bold stays bold; table cells wrap with a visible thin scrollbar; list actions under the title; `PieChart` overridden in `library.ts` to draw solid slices (`variant: "pie"`). Screenshots in `images/2026-12-24-genui-t-o/`.
- **T-A as built:** `A2UI_AGENT_EXAMPLES` gains a comparison (Table + bar Chart in a Column) and a how-to (numbered steps: a templated List of Cards, the number in the data); rule 1 names "a table with a chart to compare" and "numbered steps for a how-to". Format prompt 6,513 Gemini tokens (was 6,195); a test keeps it under 26,000 characters. Check run (1 run each, P01/P05/P08): all three UI, no fallback. Screenshots in `images/2026-12-24-genui-t-a/`.
- **P-O as built (decision 13):** `RadioItem` and `CheckBoxItem` take their description as an optional last argument (`RadioItem(label, value, description?)`, `CheckBoxItem(label, name, defaultChecked?, description?)`) with the note "description only when the label alone is unclear, ≤40 chars", and the form example has none. This changes the upstream argument order, and both corgi libraries define it the same way. `StepsItem` asks for titles without numbers and for commands in backticks, and the Steps view drops a repeated leading number. Table cells and headers wrap (long words too) with a 4rem minimum and 6px side padding: the three R1b tables that needed sideways scroll at 390px (356, 498 and 515px wide in a 298px box) now fit. Format prompt 3,966 Gemini tokens (was 3,948). Check run (1 run, P01/P04/P08): table fits; checkboxes bare and radio descriptions 25–45 chars; commands as code. Screenshots in `images/2026-12-24-genui-p-o/`.
- **R1b:** rerun R1 the same way (3 runs each, same prompt set) and report pass/fail per target against the baseline in `/tmp/corgi-mode-plan/R1b-RESULTS.md`. No production flag changes.
- **R1c (2026-12-24, origin/main cf29f2d, after P-O #108 and P-A #109):** same method as R1b (90 turns, 0 errors, decisions 9–13). Every target except the rubric passes for both modes: OpenUI 0/30 fallbacks, UI 27/27, content kinds 2, table share 19 %, 18.6 s, 3,966 tokens; A2UI 1/30 fallbacks (P06 r3 invalid; cause not recoverable from the record), UI 26/27, content kinds 2, table share 20 %, 15.9 s, 6,513 tokens. Rubric: anchored to R1b, OpenUI 4.38 (+1.02, pass by 0.02) and A2UI 4.16 (+0.78, fail); a fresh pass gives 4.62 (+1.26) and 4.50 (+1.12), with scorer drift of about +0.3 visible on unchanged prompts. Which scoring decides the switch-on is the user's call; no flags changed. Results in `/tmp/corgi-mode-plan/R1c-RESULTS.md`.
- **Decision 14 (user, 2026-12-24):** switch both OpenUI library mode and A2UI (basic catalog) on in production after R1c. PR-R2 sets `GENUI_OPENUI_LIBRARY=chat` and `GENUI_A2UI_CATALOG=basic` in the Cloud Run env (`backend.yml`) and `VITE_GENUI_OPENUI_LIBRARY=chat` and `VITE_GENUI_A2UI_CATALOG=basic` in the frontend build env (`frontend.yml`); `GENUI_OUTPUT_MODES=openui,a2ui`, `AGENT_MAX_STEPS=5`, `GENUI_REASONING=true` and `GENUI_UI_COMPONENTS` were already set. Rollback: revert PR-R2. The 30-day production fallback target (≤ 5 %) starts when R2 deploys. Next: PR-A3, the A2UI corgi Table at 390 px.
- **A3 as built:** the table cell and header rules from P-O (6px side padding, wrapping, `overflow-wrap: anywhere`, 4rem–16rem cell width, top alignment) live once in `frontend/src/components/ui/tableCells.css`. Each rule names both `.corgi-openui .openui-table-cell`/`-head` and `.corgi-table-cell`/`-head`. `TableCard` (used by A2UI's Table, Tools mode and the chart's "Show table") takes the corgi classes in place of `whitespace-nowrap px-3`, and `theme.css` no longer has its own copy. At 390px every corgi and OpenUI table in the R1c grid fits (before: P01 A2UI +27px, P01 Tools +175px, P07 Tools +157px). Known trade-off: on a dense four-column table, `anywhere` splits long words mid-word; `break-word` keeps words whole but leaves P07 Tools 16px too wide. Screenshots in `images/2026-12-24-genui-a3/`.
- **T2 as built (after the BFF incident, #113):** each corgi validator's rules are listed once in `VALIDATOR_RULES` (`frontend/`/`backend/src/ui/catalog.ts`); every hand-written check carries its rule id, and each component's tool guidance ends with `Rules: …`, which reaches the Tools description, the A2UI catalog and the OpenUI signature. `ruleParity.test.ts` fails CI when a validator check has no listed rule, a listed rule has no failing example, or any mode's prompt drops a taught rule; only the 64 KiB props cap is untaught. `genui.block_failure` adds `component`, `rule` and `path` (ids and paths only, never labels or text; tested). Eval records keep `decodeErrors`. The eval set gains P11 (BFF architecture diagram). **Process rule for switch-on reports:** every eval fallback gets its decode error stated, or is marked unexplained, and an unexplained fallback blocks switch-on.
- **F1 as built:** the A2UI link scan skips inline code spans and fenced code blocks (they are never clickable), so an OAuth answer may name `myapp://callback` in code; real links and `openUrl` targets still need https. Optional positional arguments decode with `_` or `null` as the signature's `?` says: the Express compiler gets a copy of the catalog whose optional enums also allow `null` (SDK bug, see §11), and `a2uiOptionalArgs.test.ts` checks every component's `?` markers against the catalog and decodes each optional argument both ways. Found by rerunning P06 with T2's decode errors (1 of 6 A2UI runs: `myapp://callback` in inline code); the R1c r3 record itself cannot be regenerated.
- **K1 as built (decision 15):** `backend/src/eval/contentKinds.ts` holds `COMPONENT_ROLES` for Tools (typed by the ui component names), OpenUI (every library component) and A2UI (every agent catalog component); tests fail for any component without a role. Roles: content with a kind shared across modes (OpenUI Bar/Line/PieChart and A2UI Chart are all `chart`; ListBlock and A2UI List are both `list`), part, input-form (one `form` kind per form, its inputs and submit included), layout (Tabs and Accordion too), follow-up, link, and by-action buttons. The chart-repeats-table rule (decision 16) is in the eval README. `summarize` throws on an OpenUI program that does not parse (`--allow-unparsed` leaves it out and counts it); a program whose only errors are argument type mismatches from a later signature change still counts (`staleArgumentTurns`), so the R1 and R1b P04 forms count again instead of scoring 0. The two committed summaries are rewritten with these rules. Old and new numbers (content kinds median, answers with ≥ 2 kinds, content table share; "used" is the number in the results files, "main" is today's summarizer before K1, which scores the 6 stale R1/R1b P04 forms 0):

  | Run | Mode | Kinds used | Kinds main | Kinds new | Answers ≥ 2 kinds new | Table share used | Table share new | Target result used → new |
  |---|---|---|---|---|---|---|---|---|
  | Baseline | Tools / OpenUI / A2UI | 1 / 1 / 1 | 1 / 1 / 1 | 1 / 1 / 1 | 0/17 / 0/21 / 0/19 | 83 / 65 / 71 % (all components) | 90 / 78 / 86 % | — |
  | R1 (≥ 3) | Tools / OpenUI / A2UI | 1 / 2 / 1 | 1 / 2 / 1 | 1 / 1 / 1 | 0/17 / 7/30 / 0/27 | 74 / 19 / 20 % | 84 / 37 / 45 % | kinds FAIL → FAIL; share OpenUI pass → pass, A2UI pass → FAIL |
  | R1b (≥ 2) | Tools / OpenUI / A2UI | 1 / 2 / 2 | 1 / 2 / 2 | 1 / 1 / 1 | 0/19 / 8/29 / 0/30 | 74 / 20 / 21 % | 87 / 42 / 60 % | kinds PASS → FAIL (both); share pass → FAIL (both) |
  | R1c (≥ 2) | Tools / OpenUI / A2UI | 1 / 2 / 2 | 1 / 2 / 2 | 1 / 1 / 1 | 0/17 / 4/30 / 0/29 | 71 / 19 / 20 % | 90 / 42 / 55 % | kinds PASS → FAIL (both); share pass → FAIL (both) |

  In R1b and R1c every OpenUI and A2UI answer with a table and a chart (36) repeats the table under the rule; follow-ups appear in 26–27 OpenUI UI answers per run. Tools is the control and stays at 1.
- **FU as built (decision 15):** corgi's suggestion chips are the one follow-up UI in every mode. They come after every turn and render under any assistant message (`AgentLoop` → SSE → `SuggestionButtons`, no mode check); 29 of 30 OpenUI UI answers in R1c had them. The OpenUI library prompt no longer offers FollowUpBlock or FollowUpItem: overlay rule 4, the example's `followUp` and the two library notes about them are gone, and the prompt is generated from the library without them (`curateOpenUILibrary(..., 'prompt')`). The parse schema still holds them (`OPENUI_LEGACY_COMPONENTS`, `curateOpenUILibrary(..., 'parse')`), so a FollowUpBlock the model writes anyway, or one in an older stored answer, decodes rather than failing as an invalid block. The renderer draws it as nothing, the text summary leaves it out, and its items are not a control (no "Answered"). Its items are dropped and never turned into suggestions: that is the simpler of the two allowed options, and the chips path already covers every turn. The eval role table keeps them as follow-ups, for older records. The OpenUI format prompt goes from 4,066 to 3,908 tokens (Gemini countTokens, format prompt only, as in decision 9), back under the 4k target. The note that clicking a ListItem with `@ToAssistant` sends its text went too, because it shared a line with FollowUpItem.
- **T3 as built (decision 16):** A2UI rule 1 now lists "a table to compare, with a chart only when it shows something the table does not (a trend over time, shares of a whole)" in place of "a table with a chart to compare". T-A's comparison example keeps its rent table, but its chart is now a line of Tokyo rent over 2021–2025, a trend the table does not hold; a test scores the example with the content-kind metric (`kinds` chart + table, `chartRepeatsTable` false). The old example's bar chart repeated the table's numbers, and the metric scored it as one kind. The A2UI format prompt goes from 6,653 to 6,735 tokens. OpenUI rule 1 gets the same sentence in place of "a comparison" (t16: decision 16 applies to every mode, and 15 of the 36 repeating R1b/R1c answers were OpenUI); the OpenUI examples hold no chart, which a test keeps true, and its format prompt goes from 3,908 to 3,933 tokens. Tools is unchanged: it describes each tool on its own and pairs nothing. Check run (A2UI, P01 and P05 × 2): 4/4 UI, 0 fallbacks, 0 charts repeating a table; all four answered with a table alone (median 1 kind, table share 100 %), as the rule asks when there is no trend or share to show.
- **Gentler display as built (BFF-INVALID.md §5):** **A.** When only a Diagram, Sequence or Flashcards breaks its rules in an OpenUI library or A2UI agent block, the decoder accepts the block and reports the component in `componentFailures`; the rest renders. The component shows "This diagram couldn't be shown." ("This sequence diagram…", "These flashcards…") and, when its props are readable, an outline in plain text: the title and the nodes with their edges, the messages, or the cards, from the same `diagramOutline`/`sequenceOutline`/`flashcardsOutline` that write a valid component's fallbackText, read leniently by `corgiOutline` (`ui/catalog.ts`, shared with the frontend view `CorgiFailure`). The stored text summary uses the same notice and outline, not the raw props. Table and Chart still fail the whole block. The turn counts as rendered: `genui.turn` gains `partialFailures`, each failed component logs `genui.block_failure` with code `component_invalid`, and the eval summary sums `partialFailures` (older records count 0). `genui_block_failures` leaves `component_invalid` out, so it still counts only blocks shown as text, and the new `genui_component_failures` metric (labels `mode`, `component`) and dashboard tile count the rest. **B.** When the whole block is unusable (syntax, unknown component, link policy, too large, cut off), the OpenUI library and A2UI agent formats show "Couldn't show this as UI, so here is a text version." followed by the block's text version, or the notice alone when it is empty; never the raw code. Decode hands back the text version (`textVersion`) built from what it produced itself: for A2UI the compiled surface with quoted names bound, for the OpenUI library the same parse result, so a later render refusal gets it too (Codex on #119); formats that show text versions say so with `textVersions: true`. The text version rides on the notice part as `fallbackText`, counted in the content, the history, degraded storage, copy-to-clipboard and the suggestion prompt, and written after the notice text where notices become plain text (v1, and v2 without `GENUI_ACTIVITY`). It renders through `MarkdownMessage externalLinks`, which makes only https links clickable, as do the other fallback views; both summaries also turn links the link policy rejects into plain text before storing (`linkSafeText`). The raw source is kept on the notice part as `source` (up to 16 KiB of UTF-8, and at most 64 KiB per message so the Firestore document stays well under 1 MiB) and is not displayed. Tools and the classic formats are unchanged. Known gap, accepted (t16): a v2 frontend cached from before the deploy, with activity on, does not know `fallbackText` and shows the notice without the text version until the service-worker update bar (#75) reloads it; no capability signal is added for that short window. #114's fixtures in `core/AgentLoop.invalidBlocks.test.ts` are flipped to these expectations. Rulings: a render-time failure that names its component (no study material, no room left in the message) keeps its reason in the B notice ("Couldn't show this as a card (…), so here is a text version."), because the reason tells the user why; the 64 KiB per-message cap on hidden sources is mine, from the per-step output limit (15,000 tokens) times several steps. The local e2e stack runs the classic formats, so the library paths are covered by unit and AgentLoop tests, not Playwright. Screenshots in `images/2026-12-26-genui-gentler/`.

---

## 8. Builder check (self-review; no subagent was allowed)

- **Settled as my call:**
  - The 4-rule overlay wording.
  - Read-only older surfaces.
  - Action → visible user message text format.
  - Caps raised to 120.
  - Fixtures through the stub adapter.
  - The library schema generated at build time and checked in.
- **Open for the user:** the decisions section after the summary.
- **Not verified:**
  - Whether `react-ui` or `react-lang` send browser telemetry. Task O3's bundle test decides; a hit blocks the PR.
  - How Express-format reliability compares with the hand-compact JSON spike. A1/R1 measure it.
  - Bundle sizes; the PRs record them.
  - Real phone behaviour of the new renderers.

## 9. Decisions

See "Decisions for the user" right after the summary at the top.

Later decisions: decision 7 (Task A1), decisions 8 (Task R1), 9 and 10 (§5).

## 10. Out of scope (proposed)

- Repair, retry or bracket fixing (user decision).
- Progressive rendering while a block streams (both libraries support it). A later PR can add it after R1.
- A2UI incremental updates of an earlier surface (canvas mode), and OpenUI `Query`/`Mutation`/`$state` writes.
- Migrating old messages.
- Images, video and audio (D4).
- New Tools-mode tools (D7 B).

## 11. Follow-up: Revert to official A2UI libraries

The A2UI workarounds in A1 and A2 are temporary (user, 2026-12-24). When upstream a2ui-project/a2ui fixes SDK validation and the `@a2ui/react` bugs, corgi goes back to the official libraries and reverts every workaround below. Each one lives in its own module, so the revert is a clean swap. Upgrade the pins as D10 says (exact versions, one E1 run), then rerun A1's local render check (live Gemini surfaces with a form and a templated link list, at 390 px and desktop) before reverting.

| Workaround | Upstream bug it covers | Revert | Stays after the revert |
|---|---|---|---|
| corgi's own structural A2UI validator (schema keywords, required props, ids/refs, root reachability, cycles) | `@a2ui/web_core` 0.19.0 validation: PR #4884 (reads zod 3's `error.errors` under zod 4) and issue #4629; with a catalog loaded from JSON the topology check misses children | Delete `backend/src/ui/formats/a2ui/corgiValidator.ts` and its test. In `a2uiSurface.ts`, call the SDK/web_core validator in its place, and move the `MAX_A2UI_SURFACE_COMPONENTS` / `MAX_A2UI_SURFACE_DEPTH` limits there | `a2uiSurface.ts` and its tests (the behaviour suite), `a2ui/linkPolicy.ts`, `a2ui/corgiComponents.ts`, `a2ui/surfaceMessages.ts`, the size limits |
| Form checks (`required`, `email`, `regex`, `length`, `numeric`) left out of the catalog and the prompt (D2 deviation) | web_core 0.19.0 rejects compiled `checks` (same PR #4884 / issue #4629) | Delete `backend/src/ui/formats/a2ui/withoutChecks.ts`. The generator keeps the `Checkable` mixin and the check functions; `a2uiAgentSdkPrompt()` becomes the raw SDK snippet. Regenerate `a2ui-agent-catalog.json`. Flip the generator test "has no form checks" and drop the a2uiAgent test "prompt teaches no form checks" | The overlay rules and examples, which may then show a `required` check |
| corgi's own React views for the 14 basic components (A2) | `@a2ui/react` 0.17.2 + web_core 0.19.0 (found 2026-12-24, no upstream issue found yet): template children `{path, componentId}` reach `List` unexpanded and render nothing; clicking a `Button` with an event action throws `props.action is not a function`, so no action reaches the handler | Delete `frontend/src/components/genui/a2ui/views/*` and render with `A2uiSurface` and `basicCatalog.copyWith({catalogId})`, keeping corgi's views only for the 5 corgi components (`views/Corgi.tsx`, which renders them through `UiPartView`). The stock renderer has no surface-wide expansion budget (`views/budget.ts`, `a2ui/limits.ts`): keep the backend expansion check, and do not revert until the stock renderer caps nested templates or corgi wraps it with an equivalent cap | The A2 tests for template expansion, button actions and the per-component table (they then run against the stock components) |
| Plain copies of web_core's `BASIC_FUNCTIONS` in the client catalog (A2) | web_core 0.19.0 under zod 4 (its own dependency range, `^4.6.6`; found 2026-12-24, no upstream issue found yet): the runtime argument schema of `formatNumber`, `formatCurrency`, `pluralize` and others is built with `z.ZodEffects`, which zod 4 does not have, so every such call reports `EXPRESSION_ERROR` and renders empty | Delete `frontend/src/components/genui/a2ui/functions.ts` and pass `BASIC_FUNCTIONS` (or `basicCatalog`) directly. The a2ui functions test "web_core BASIC_FUNCTIONS still fail under zod 4" fails when upstream fixes it | The functions test table (it then runs against the stock functions) |
| The allowed values of nested enums appended to descriptions in the generated catalog | Not a bug: the SDK's Express prompt shows "Must be one of" only for top-level enums, and Gemini guessed `align: "start"` | Delete `backend/src/ui/formats/a2ui/nestedChoices.ts` once the SDK prompt lists nested enum values; the a2uiAgent test "names the allowed values of every nested choice" tells | The test |
| Optional enum arguments accept `null` in the compiler's copy of the catalog (`backend/src/ui/formats/a2ui/nullableEnums.ts`, F1) | `@a2ui/agent` 0.4.1 `CatalogSchemaHelper` `findEnum` takes the first `enum` inside `anyOf`/`oneOf` and drops the `{"type":"null"}` branch, so the Express compiler rejects `null` for a property the catalog marks optional or nullable ("Value 'null' is not a valid enum choice…"), while `_` works (found 2026-12-25, no upstream issue found yet) | Delete `nullableEnums.ts` and compile with the prompt's `loadedCatalog()` again | `a2uiOptionalArgs.test.ts` (every optional positional argument accepts `_` and `null`) |

**Possible later consolidation (not a workaround; decision of 2026-12-24 on #109):** `a2uiSummary.ts` walks the component graph with its own catalog-typed rules (one per component) and its own visit budget, while `quotedBindings.ts` and the validator share `a2uiSurfaceGraph` (child discovery from the catalog schema's ComponentId/ChildList properties). It stays as is: it does not scan keys, it is budgeted, and it only runs on validated surfaces. A later change could split node building from the limit checks so the summary reuses the shared child discovery and keeps its own budget.

## Sources (WebSearch, 2026-12-23; package facts checked in the npm tarballs)

- A2UI v1.0 basic catalog guide: https://a2ui.org/specification/v1.0-basic-catalog-implementation-guide/ ; protocol: https://a2ui.org/specification/v1.0-a2ui/ ; catalogs: https://a2ui.org/concepts/catalogs/ ; inference formats: https://a2ui.org/concepts/inference-formats/ ; agent development: https://a2ui.org/guides/agent-development/ ; "Fast, reliable A2UI, with swappable inference formats": https://developers.googleblog.com/en/fast-reliable-a2ui/ ; Lit renderer component groups: https://github.com/a2ui-project/a2ui/tree/main/typescript/renderers/lit ; TS agent SDK PR: https://github.com/a2ui-project/a2ui/pull/2814
- OpenUI: https://www.openui.com/docs/api-reference/react-ui ; https://www.npmjs.com/package/@openuidev/react-ui ; skill reference: https://github.com/thesysdev/skills/blob/main/skills/openui/SKILL.md ; OpenUI spec pages cited in OPENUI-SPEC-VS-CORGI.md.
- Checked locally (npm pack, `--ignore-scripts`, telemetry env set): `@openuidev/react-ui` 0.20.8 (84 chat-library components, `openuiChatPromptOptions`), `@openuidev/react-lang` 1.4.1, `@openuidev/lang-core` 1.4.1 (`generatePrompt` options `inlineMode`, `toolCalls`, `bindings`, `editMode`, `preamble`, `examples`, `additionalRules`), `@a2ui/web_core` 0.19.0 (v1 basic catalog: 18 components, zod schemas, `MessageProcessor`), `@a2ui/react` 0.17.2 (`A2uiSurface`, `MarkdownComponentContext`), `@a2ui/agent` 0.4.1 (`A2uiGenerator`, `DirectJsonFormatFactory`, `ExpressFormatFactory`, `parseResponse`, `openStream`).
- Token counts: Gemini `countTokens`, model `gemini-3.6-flash`, on the exact generated texts in `/tmp/corgi-mode-plan/` (`upstream-openui-*-prompt.txt`, `a2ui-agent-*-prompt.txt`, `proto/a2ui-spike-prompt.txt`).
