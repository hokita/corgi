# Generative UI next: in-bubble parts, diagrams, sequence, flashcards. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render every ui part inside the assistant's message bubble, then add three catalog components: `render_diagram` (flowchart + state), `render_sequence` and `render_flashcards`.

**Architecture:** Step 1 changes only how `AssistantParts` groups parts: consecutive text, ui and notice parts share one bubble, and any other part ends it. Steps 2–4 each add one render tool following the step 5/6 pattern:

- a Zod schema in `ui/catalog.ts`, copied byte-for-byte into the frontend
- a `RenderTool` entry in `core/renderTools.ts` with validation, retry and fallback text
- a `UiComponent` flag value
- a stub script and e2e tests
- a lazily loaded card in `frontend/src/components/ui/`

**Tech Stack:** TypeScript, Express, Zod 4, React 18, Tailwind, Vitest, Playwright, Firebase emulators; `@dagrejs/dagre` (new, step 2 only, lazy).

**Spec:** `docs/superpowers/specs/2026-12-12-generative-ui-design.md` (catalog rules, §7). The approved research plan for this work is https://claude.ai/artifact/PPAjX5N8dDQJvqavoiG9oV. Decisions taken there and in follow-ups:

- **Q1 order:** diagram, then sequence, then flashcards.
- **Q2 layout:** dagre, lazy-loaded.
- **Q3 flashcard content:** only from `get_english_mistakes` in the same turn, or material the user pasted.
- **Q4 flashcard progress:** session-only.
- **Q5 diagram provenance:** diagrams have `needsData: false`, and the description says "explain, don't invent facts".
- **Q6 grounded diagrams:** allowed after the grounded text and sources.
- **Q7:** include "Copy as Mermaid".
- **Q8 limits:** 24 nodes / 40 edges, 6 participants / 30 messages, 30 cards.
- **Bubble rule (2026-12-15):** a bubble holds consecutive text, ui and notice parts; sources, reasoning and activity end it.

## Global Constraints

- One PR per step, each from a fresh worktree off the latest `origin/main`. Start a step only after the previous PR is merged.
- No code comments. No lint or type suppressions. Write a failing test first.
- Do not touch `.github/workflows/backend.yml`. The new flag values `diagram`, `sequence` and `flashcards` go only into `backend/.env.e2e` and the docs.
- Every model-supplied string is rendered as text through React: no `innerHTML`, no `foreignObject`, no model URLs, no model CSS.
- Tool schemas stay inside `portableSchema`: fixed keys, every key required, nullable for optional, enum, `min/maxItems`. Ids, references and lengths are re-checked in Zod `superRefine`.
- No array directly inside an array (Firestore).
- Caps: ≤ 4 ui parts per message, ≤ 64 KB props, the 384 KiB ui storage budget. These are unchanged and apply to the new components.
- Grounding: a ui part never splits grounded text. It follows its step's text and sources (already true in `AgentLoop`). Search Suggestions are always shown and never stored.
- Phone width 375 px: no page-level horizontal scroll. Wide content scrolls inside its card.
- The app has no dark mode (no `dark:` classes), so there is nothing to check for it.
- Every PR body shows as-is and to-be screenshots side by side, taken from the local app with the stub adapter. Save them in `docs/superpowers/screenshots/<step>/` and link them via `blob/<sha>/…?raw=true`.
- Verification for every PR:
  - backend: `npm run lint`, `npx tsc --noEmit`, `npm test`
  - frontend: the same three commands
  - e2e: `npx playwright test`

## Review Focus

1. **Grounded turn that continues after the sources** (text1 → sources → chart → text2). Expected: two bubbles with chips and Search Suggestions between them, never a chart above the suggestions. Test: Task 1.1 unit + Task 1.2 e2e.
2. **A reply that is only a ui part, or whose text parts are empty.** Expected: one bubble holding the card, and no empty grey bubble. Test: Task 1.1.
3. **375 px phone with a table or diagram wider than the screen.** Expected: the card scrolls inside the bubble, and `document.documentElement.scrollWidth === clientWidth`. Test: Task 1.2 e2e (table), Task 2.4 e2e (diagram).
4. **Diagram edges that point at unknown ids, duplicate ids, or a cycle.** Expected: unknown or duplicate ids get a tool error with retry; cycles render. Test: Task 2.1 catalog, Task 2.3 layout.
5. **Reload of a conversation by a client that does not declare a new component.** Expected: the server-built fallback markdown, inside the bubble. Test: Task 2.2 route test, plus the history e2e of each step.

---

## Step 1 (PR 1): ui parts inside the message bubble — S

Branch `feat/genui-bubble`. Files:
- Modify: `frontend/src/components/AssistantParts.tsx`, `frontend/src/components/ui/UiPartView.tsx`, `backend/src/providers/StubModelAdapter.ts`
- Tests: `frontend/src/components/AssistantParts.test.tsx`, `frontend/src/components/ui/UiPartView.test.tsx`, `backend/src/providers/StubModelAdapter.test.ts`, `e2e/tests/tables.spec.ts`, `e2e/tests/charts.spec.ts`, new `e2e/tests/bubble.spec.ts`

### Task 1.1: group parts into bubbles

**Interfaces:**
- Produces: a module-private `toBlocks(parts: Part[]): Block[]` in `AssistantParts.tsx`, with `Block = { kind: 'activities'; parts: ActivityPart[] } | { kind: 'bubble'; parts: Part[] } | { kind: 'part'; part: Part }`. A `bubble` collects consecutive `text`, `ui`, `notice` and unknown-with-`fallbackText` parts. `reasoning`, `sources` and `activity` end a bubble. A bubble whose parts render nothing (only empty-text parts) is dropped.
- DOM contract (used by e2e):
  - Each bubble is `data-testid="message-balloon-assistant"`; it gets `w-full` when it contains a ui part.
  - Each text part inside it is `data-testid="assistant-text"`.
  - Notices stay `data-testid="notice"`, now inside the bubble.
  - Unknown parts stay `data-testid="part-fallback"`, rendered without their own balloon styling.

- [ ] **Step 1: Failing tests in `AssistantParts.test.tsx`:**
  - `keeps text, a table and closing text in one bubble, in stream order`: parts text "Here are the rents." / ui table / text "Tokyo is the most expensive.". Expect exactly one `message-balloon-assistant`, `within(bubble)` has `table-card` (await, lazy), and `assistant-text` texts `['Here are the rents.', 'Tokyo is the most expensive.']`, with the card between them by `compareDocumentPosition`.
  - `splits the bubble at a grounded sources part`: text1 / sources (with attribution) / ui chart / text2. Expect 2 bubbles; `sources` follows bubble 0 and precedes bubble 1; bubble 0 has no `chart-card`; bubble 1 has `chart-card` then text2.
  - `splits the bubble at reasoning and activity rows`: text / activity / reasoning / text gives 2 bubbles, with the rows between them.
  - `puts a notice inside the bubble after the text`: replaces the old "outside" test.
  - `renders no bubble for empty text parts only`.
  - `gives the bubble the full width when it holds a ui part`: replaces the container-width test; the container keeps `w-full` too.
  - `renders an unknown part's fallback inside the bubble`.
- [ ] **Step 2:** run `cd frontend && npx vitest run src/components/AssistantParts.test.tsx` and expect the new cases to FAIL.
- [ ] **Step 3: Implement `toBlocks` and the `Bubble` renderer in `AssistantParts.tsx`.**
  - Bubble classes: `BALLOON` plus `flex flex-col gap-2 min-w-0`.
  - Text goes in `div[data-testid=assistant-text]` with `MarkdownMessage`.
  - ui goes in `Suspense` + `UiPartView`.
  - Notice: italic `text-xs text-gray-500` row.
  - In `UiPartView`, the invalid-props fallback becomes a plain `div[data-testid=ui-fallback]` with no balloon classes; update its test.
- [ ] **Step 4:** run the frontend tests and expect them to PASS. `MessageList` tests stay green unchanged.
- [ ] **Step 5:** commit `feat: render ui parts inside the assistant bubble`.

### Task 1.2: stub `/grounded-chart` + e2e

**Interfaces:**
- Produces the stub script `/grounded-chart`, checked before `/grounded`.
  - Step 0: `builtin_tool` start/end, then text `Rents rose in both cities, faster in Tokyo.`, then `citations` (same as `/grounded`), then a `render_chart` call with `STUB_CHART`, ending with `tool_calls`.
  - Step 1: text `Tokyo rose fastest.`
  - When `render_chart` is not offered, it behaves like `/grounded`.

- [ ] **Step 1: Failing tests.**
  - `StubModelAdapter.test.ts`: `/grounded-chart` yields text, then citations, then a render_chart call in step 0, and the closing text in step 1.
  - e2e `bubble.spec.ts`:
    - `puts the table and both texts in one bubble, live and after a reload`
    - `splits a grounded chart turn at the sources`: 2 bubbles; Search Suggestions region between them; `chart-card` inside bubble 2; after a reload the same holds, without Search Suggestions.
    - `has no page-level horizontal scroll at 375 px with a table`
  - Update `tables.spec.ts` / `charts.spec.ts` to the new DOM contract: one bubble, `assistant-text` order, card inside the bubble.
- [ ] **Step 2:** run the backend stub test and expect FAIL. Run `cd e2e && npx playwright test bubble tables charts` and expect FAIL on main's frontend.
- [ ] **Step 3:** implement the stub script.
- [ ] **Step 4:** run all backend, frontend and e2e checks and expect PASS.
- [ ] **Step 5:** screenshots at 390 px: as-is (origin/main frontend) and to-be for `/table`, `/chart` and `/grounded-chart`, saved in `docs/superpowers/screenshots/genui-bubble/`.
- [ ] **Step 6:** update spec §5 ("How it looks in the UI") with the bubble rule. Commit, push, open the PR.

## Step 2 (PR 2): `render_diagram` (flowchart + state) — M

Branch `feat/genui-diagram`. New dependency: `@dagrejs/dagre` (frontend only).

### Task 2.1: catalog schema (backend, copied to frontend)

**Interfaces:**
- Produces in `ui/catalog.ts`:
  - `diagramProps` (Zod)
  - `type DiagramProps`
  - `validateDiagram(value: unknown): Validation<DiagramProps>`
  - `diagramFallbackText(props: DiagramProps): string`
  - `diagramMermaid(props: DiagramProps): string`
  - `MAX_DIAGRAM_NODES = 24`, `MAX_DIAGRAM_EDGES = 40`

Shape:

```ts
{
  kind: 'flowchart' | 'state'
  title: string                      // 1–120
  direction: 'down' | 'right' | null
  nodes: {
    id: string                       // 1–32, /^[a-z0-9_]+$/
    label: string                    // 1–60
    shape: 'step' | 'decision' | 'start' | 'end' | 'state' | null
    tone: 'neutral' | 'good' | 'warn' | 'bad' | null
  }[]                                // 2–24
  edges: {
    from: string
    to: string
    label: string | null             // ≤ 40
  }[]                                // 1–40
  caption: string | null             // ≤ 300
}
```

- [ ] Tests `backend/src/ui/diagramCatalog.test.ts`:
  - accepts the stub flowchart and the stub state diagram
  - rejects:
    - duplicate node id (`nodes.3.id: duplicate id "x"`)
    - edge to unknown id (`edges.2.to: unknown node "y"`)
    - `state` kind with a `decision` shape
    - two `start` nodes
    - a duplicate edge (same from/to/label)
    - a bad id character
  - allows self-loops and cycles
  - `portableSchema(z.toJSONSchema(diagramProps))` does not throw
  - normalised props contain no array-in-array
- [ ] `diagramFallbackText`:
  - bold title
  - an ordered list of nodes in input order: `1. Label` + nested `- yes → Validate props` per outgoing edge (edge label, or `→ target` when unlabeled)
  - then the caption
  - all text escaped with the existing `plainMarkdown`
  - test: exact output for a 4-node fixture
- [ ] `diagramMermaid`:
  - `flowchart TD`/`LR` or `stateDiagram-v2`
  - node ids as given
  - labels in double quotes, with `"` replaced by `#quot;`
  - decision `{}`, start/end `([ ])` for flowchart, `[*]` for state start/end
  - test: exact output for one flowchart and one state fixture
- [ ] Copy to `frontend/src/ui/catalog.ts`; the existing equality test must stay green.

### Task 2.2: render tool, flag, history downgrade

**Interfaces:**
- Consumes `validateDiagram`, `diagramFallbackText` (2.1).
- Produces:
  - `UiComponent` adds `'diagram'`
  - `UiItem` adds `{ component: 'flowchart' | 'state_diagram'; props: DiagramProps }`
  - `RENDER_DIAGRAM: RenderTool` with `needsData: false` and give-up text `Do not call render_diagram again. Describe the steps as a numbered list in your reply instead.`
- Description: "Show a process as a flowchart (steps and decisions) or a state diagram (states and the events that move between them) when branches, loops or transitions matter. Explain; don't invent facts: if the user needs facts you don't know, search first. Use short labels; after calling it, add at most one or two sentences."
- History stand-in: `[flowchart "<title>": N nodes, M edges]`, with `state diagram` for state.

- [ ] Tests in `renderTools.diagram.test.ts` (one test for each behaviour):
  - offered only when `diagram` is enabled
  - valid call → ui item `flowchart` / `state_diagram` with server fallback text
  - invalid then invalid → withdrawn with the give-up text
  - accepted with no data tool (needsData false)
  - counts toward the 4-part limit
- [ ] Tests in `app.test.ts`: `uiComponents('table,diagram')` returns `['table','diagram']`.
- [ ] Route test: history without `flowchart` in `?components=` → fallback text part.
- [ ] Stub `/diagram`:
  - step 0: text `Here is the flow.` + `render_diagram` with a fixed 6-node flowchart (includes a back-edge)
  - step 1: `Charts need data first.`
  - `/state`: the same with the 5-state reply-stream diagram
  - `.env.e2e`: `GENUI_UI_COMPONENTS=table,chart,diagram`

### Task 2.3: layout (frontend, pure)

**Interfaces:**
- Produces `frontend/src/components/ui/diagramLayout.ts`:
  - `layoutDiagram(props: DiagramProps): Promise<DiagramLayout>`, which dynamically imports `@dagrejs/dagre`
  - `DiagramLayout = { width: number; height: number; nodes: { id: string; x: number; y: number; width: number; height: number; lines: string[] }[]; edges: { from: string; to: string; label: string | null; points: { x: number; y: number }[]; labelAt: { x: number; y: number } | null }[] }`
  - `wrapLabel(label: string, maxChars: number): string[]`, at most 2 lines, with `…` on overflow

- [ ] Tests (`diagramLayout.test.ts`):
  - every node and edge laid out
  - a cycle produces finite points
  - `direction: 'right'` gives larger x spread than y
  - `wrapLabel` splits at spaces, caps at 2 lines with `…`
  - node width grows with the longest line (fixed 7 px/char estimate, 12 px font)

### Task 2.4: DiagramCard + e2e

**Interfaces:**
- Consumes `layoutDiagram`, `diagramMermaid`, `chartAsTable`-style list (`diagramFallbackText`).
- Produces `DiagramCard({ props }: { props: DiagramProps })`, wired into `UiPartView` for `flowchart` / `state_diagram` with version 1. `RENDERABLE_COMPONENTS` adds both names.

Card contents:
- title
- the SVG: `role="img"`, `aria-label` = `"<Flowchart|State diagram>: <title>"`, `viewBox` = layout size, `width="100%"`, inside an `overflow-x-auto` wrapper that keeps a 320 px minimum per 4 ranks
- shapes per type:
  - `step`: rounded rect
  - `decision`: hexagon
  - `start`/`end` in a flowchart: pill
  - `state`: rounded rect with rx 14
  - state `start`/`end`: filled dot / ringed dot
- tones from a fixed 4-colour palette, plus shape, so colour is never the only signal
- arrow markers
- "Show as list" toggle: `aria-expanded`, renders `diagramFallbackText` through `MarkdownMessage`
- "Copy as Mermaid" button: `navigator.clipboard.writeText(diagramMermaid(props))`, then "Copied!" for 2 s
- before the layout resolves, the list view is shown

- [ ] Tests (`DiagramCard.test.tsx`):
  - accessible name
  - one `<g data-node>` per node with the label text
  - list toggle
  - copy writes the Mermaid text
  - labels containing `<b>` render as text
  - invalid props → `ui-fallback`
- [ ] e2e `diagrams.spec.ts`:
  - `/diagram` shows the flowchart inside the bubble live and after a reload
  - the list toggle works
  - no page-level horizontal scroll at 375 px
  - `/state` renders the state diagram
- [ ] Screenshots → `docs/superpowers/screenshots/genui-diagram/`. Spec §7.1 catalog updated. PR.

## Step 3 (PR 3): `render_sequence` — S

Branch `feat/genui-sequence`. Reuses step 2's card frame, list toggle and Mermaid copy.

- **Catalog:**
  - `sequenceProps` = `{ title, participants: { id, label ≤ 30 }[] 2–6, messages: { from, to, label ≤ 60, style: 'call'|'reply'|'note'|null }[] 1–30, caption }`
  - `validateSequence`
  - `sequenceFallbackText` (`1. Browser → Backend: POST message`)
  - `sequenceMermaid` (`sequenceDiagram`, `participant id as "label"`, `->>` call, `-->>` reply, `Note over a,b: label`)
  - checks: unique participant ids; from/to exist; a note may have from = to
- **Render tool:** `render_sequence`, `UiComponent` `'sequence'`, ui component `sequence_diagram`, `needsData: false`. The description has the same "explain, don't invent facts" sentence. Stand-in: `[sequence diagram "<title>": N participants, M messages]`.
- **Layout:** pure `layoutSequence(props): { width; height; columns: { id; x }[]; rows: { y; from; to; style }[] }`. Columns are 120 px apart starting at x = 60; rows are 38 px apart starting at y = 70. A self-message is drawn as a 30 px loop. No library.
- **Card:** `SequenceCard`, same frame as `DiagramCard` (extract a shared `DiagramFrame` with title, scroll wrapper, list toggle and copy button in this step). More than 4 participants scrolls inside the card.
- **Stub:** `/sequence` with the 4-participant, 7-message reply-stream example. `.env.e2e` adds `sequence`.
- **Tests, in the same pattern as step 2:**
  - catalog (valid / unknown participant / duplicate id / portable / no array-in-array, exact fallback + Mermaid)
  - render tool (flag, retry, give-up)
  - layout (positions, self-message)
  - card (name, list, copy)
  - e2e live, reload and 375 px
- Screenshots → `docs/superpowers/screenshots/genui-sequence/`. PR.

## Step 4 (PR 4): `render_flashcards` — M

Branch `feat/genui-flashcards`.

- **Catalog:**
  - `flashcardsProps` = `{ title ≤ 120, cards: { front 1–200, back 1–200, note ≤ 200 | null, tag ≤ 40 | null }[] 1–30 }`
  - `validateFlashcards`
  - `flashcardsFallbackText` (`1. front: **back** (note)`)
- **Render tool:**
  - `render_flashcards`, `UiComponent` `'flashcards'`, ui component `flashcards`
  - `needsData: true` with a stricter source: only `get_english_mistakes` returning earlier in the turn, or the user's current message being ≥ 200 characters (pasted material)
  - generalise the `RenderContext` check to a per-tool `dataSources` predicate; the chart rule is unchanged and stays covered by its existing tests
  - refusal text: `No material for flashcards: call get_english_mistakes first, or ask the user to paste what to study.`
  - description: use each saved sentence verbatim as the front with the mistake blanked, the correction as the back, and the original wording + date as the note
- **Card:** `FlashcardsCard`
  - the card face is a `button` with `aria-pressed` that flips front/back
  - the answer is announced through an `aria-live="polite"` region
  - Again / Got it advance the card; Got it marks it known for this session
  - a Shuffle button
  - progress dots with `aria-label="Card 3 of 8"`
  - when every card is known: "All N known · Start again"
  - no flip animation under `prefers-reduced-motion`
  - state in `useState` only (Q4)
- **Stub:** `/quiz`: step 0 calls `get_english_mistakes`; step 1 calls `render_flashcards` with 3 fixed cards; step 2 text `3 cards from your saved mistakes.` A bare `/flashcards` with no data is refused. `.env.e2e` adds `flashcards`.
- **Tests:**
  - catalog
  - render tool: flag, retry, refusal without data, accepted after `get_english_mistakes`, accepted for a ≥ 200-char message, chart provenance unchanged
  - card: flip with click and keyboard, live region, Again/Got it order, shuffle keeps all cards, all-known state
  - e2e live / reload / 375 px
- Screenshots → `docs/superpowers/screenshots/genui-flashcards/`. PR.
