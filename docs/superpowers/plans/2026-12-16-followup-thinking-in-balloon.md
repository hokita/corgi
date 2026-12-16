# Follow-up Thinking Inside the Previous Balloon — Implementation Plan

> **Superseded (2026-12-16)** by `2026-12-16-reply-thinking-in-own-balloon.md`: this placement misread the request. Each reply now gets its own new balloon below the user's message; nothing renders in the previous reply, and the option-B top pin is removed.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While a follow-up turn waits for its answer, show its Thinking state and streamed reasoning inside the previous assistant reply's last balloon instead of a separate grey bubble below the follow-up.

**Architecture:** `MessageList` decides once per render whether the waiting turn's Thinking section is hosted by the previous reply (`followUpHost`, a pure function in `parts.ts`). If so, the new reply renders no Thinking bubble and the previous reply renders `ThinkingProgress` with `inline` inside its host balloon: the plain-text balloon in `MessageList`, or the host bubble that `AssistantParts` picks with `hostBubbleIndex` (the last bubble that comes after every sources block). Otherwise everything renders as today. Nothing is written to the previous message; the placement is derived from the live stream state only.

**Tech Stack:** React 19 + Tailwind (frontend), Vitest + Testing Library, Playwright e2e against the stub model adapter.

**Spec:** the request in this session (summarised under Global Constraints); background in `docs/superpowers/plans/2026-12-16-thinking-bubble-reasoning.md` (#76) and `docs/superpowers/specs/2026-12-12-generative-ui-design.md` (bubble rule #68, Thinking bubble).

## Root cause (systematic-debugging, phase 1)

Reproduced locally with the stub: `/diagram` then `/muse …`. `MessageList` renders `ThinkingProgress` inside the container of the *new*, still-empty assistant message, which sits below the user's follow-up. The bubble has the same grey as the balloons but is detached from them, so after a large reply (diagram, chart) it reads as a separate window. Not a regression of #76; it is where #76 placed the bubble for every turn.

## As-is / to-be

Images: `docs/superpowers/plans/images/2026-12-16-followup-thinking/{asis,tobe}-{phone,desktop}-N-*.png` (phone 390×844, desktop 1280×800). To-be images are taken from the final implementation. Side-by-side HTML: `/tmp/corgi-followup-thinking/plan.html`.

| # | State | As-is | To-be |
|---|---|---|---|
| 1 | Follow-up just sent (after a diagram reply) | separate grey "Thinking…" bubble under the follow-up | diagram balloon gets a thin divider, then "⟳ Thinking…" at its bottom; nothing under the follow-up |
| 2 | Reasoning streams | separate bubble with title + 3-line tail | same title + tail inside the diagram balloon, under the divider |
| 3 | Answer started | "Thought for Ns", activity row, answer bubble; later-step bubble below | same (section has left the previous balloon) |
| 4 | First turn in a new chat | standalone bubble | unchanged |
| 5 | Previous reply ends with sources + Search Suggestions (`/grounded`) | standalone bubble | unchanged: no bubble after the sources, so the standalone bubble stays (nothing may go between grounded text and its Suggestions, nor inside Google's widget) |
| 6 | Previous reply has a bubble after its Suggestions (`/grounded-chart`: chart + closing text after the widget) | standalone bubble | section inside that closing bubble, which comes after the widget |
| 7 | Long follow-up (14 long lines, ≈ 680 px on a phone) | bubble below the follow-up, partly in view | section pinned to the top of the list, start of the follow-up below it (option B) |

## Decision (approved: B): long follow-ups

The Thinking section now sits *above* the follow-up. Both fit on a 390×844 phone only while the follow-up is shorter than about 550 px (about 24 wrapped lines; less with the keyboard open, about 250 px). For a longer follow-up both cannot be in view at once. Options considered:

- **A. Keep today's scroll (pin to the bottom):** the follow-up's end is in view, the Thinking section is above the fold and invisible (as-is prototype screenshot, not kept). The user sees no sign that anything is happening.
- **B. Pin the Thinking section (recommended):** after the usual bottom scroll, if the section's top is above the list's top, scroll it to the top of the list (`tobe-phone-7-long-followup.png`). The section and the beginning of the follow-up are in view, the follow-up's end is below the fold. To avoid fighting the user, it only re-pins while the user has not scrolled away (same `atBottomRef`-style flag as the viewport re-pin), so the user can scroll down to reread their message.
- **C. Fall back to today's standalone bubble when the follow-up is taller than the space left** (measured after send). Always in view, but placement then depends on message length.

The user approved B.

## Open cases decided here (say if you disagree)

- "Answer started" = the new reply has a bubble block (text, ui, notice or fallback part). Before that, the new reply may already show a finished activity row ("✓ Searched the web") and a "Thought for Ns" row under the follow-up while the Thinking section stays in the previous balloon; a running activity hides the section as in #76.
- Host rule (rule 4): the previous reply's last bubble that comes after every sources block. Rich replies use `toBlocks` order; a plain-text reply's balloon is the host when its content is not empty. No host (empty, stopped-before-content or ends with sources) → today's standalone bubble.
- Suggestion buttons of the previous reply stay below its balloon, so the section is above them.
- The section reuses #76 content and a11y (`role=status` on the label only, reasoning not live); its only style change is no own background/radius and a `border-t border-gray-300 pt-2` divider. The FontAwesome spinner already honours reduced motion.

## Global Constraints

- Thinking section inside the previous reply's balloon only while: `streaming`, the last message is an assistant reply that `awaitsContent`, the message before it is the user's follow-up, the reply before that has a host bubble, and the new reply has no bubble block yet.
- Nothing may be placed between grounded text and its Search Suggestions or inside Google's widget; the #68 bubble rule is unchanged.
- `role="status"` (polite) only on the label; reasoning text outside any live region.
- Stop, error and completion clear it (`streaming=false`); later-step waits keep #76's standalone bubble.
- History-loaded chats render exactly as before; the previous message object is never changed.
- No page-level horizontal scroll at 375 px; phone and desktop.
- No code comments; no lint/type suppressions.

## Review Focus

- Previous reply is a plain-text message (no parts, e.g. older history): section goes inside its markdown balloon. → Task 2 test "hosts the section in a plain-text previous balloon".
- Previous reply stopped before any content (empty, no balloon): standalone bubble. → Task 2 test "keeps the standalone bubble when the previous reply has no balloon".
- New reply shows a finished activity before its answer: section stays in the previous balloon, activity row under the follow-up. → Task 2 test "keeps the section in the previous balloon across a finished activity".
- Grounded previous reply where text follows the Suggestions: host is the closing bubble, never the bubble before the sources. → Task 1 test "picks the bubble after the sources" and Task 4 e2e `/grounded-chart`.
- User scrolls up while reasoning streams (option B): no yank back. → Task 3 test "does not re-pin the section after the user scrolled away".

---

### Task 1: `hostBubbleIndex` and inline `ThinkingProgress`

**Files:**
- Create: `frontend/src/blocks.ts` (`toBlocks` moved out of `AssistantParts.tsx`, plus `hostBubbleIndex`)
- Modify: `frontend/src/components/AssistantParts.tsx` (`trailer` prop rendered inside the host bubble)
- Modify: `frontend/src/components/ThinkingProgress.tsx` (`inline?: boolean`)
- Test: `frontend/src/blocks.test.ts`, `frontend/src/components/AssistantParts.test.tsx`, `frontend/src/components/ThinkingProgress.test.tsx`

**Interfaces:**
- Produces: `hostBubbleIndex(parts: Part[]): number` — index into `toBlocks(foldReasoning(parts))` of the last bubble block that comes after the last sources block, `-1` if none. `AssistantParts({ parts, trailer?: ReactNode })` renders `trailer` as the last child of that bubble (nothing when `-1`). `ThinkingProgress({ step, reasoning, inline })`: `inline` drops background/padding/radius and adds `border-t border-gray-300 pt-2`; same testids and `role=status`.

- [ ] **Step 1: Failing tests** — `hostBubbleIndex`: text only → 0; text, activity → 0; text, sources → -1; text, sources, ui, text → 2; reasoning only → -1. `AssistantParts` with `trailer={<span>T</span>}`: for [text, sources, ui, text] `T` is inside the second `message-balloon-assistant`; for [text, sources] `T` is not rendered. `ThinkingProgress inline`: indicator has class `border-t` and no `bg-gray-200`; `getByRole('status')` text is "Thinking…".
- [ ] **Step 2:** `cd frontend && npx vitest run src/components/AssistantParts.test.tsx src/components/ThinkingProgress.test.tsx` → FAIL.
- [ ] **Step 3:** Implement as in Interfaces.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `feat: let a reply's last bubble host an inline Thinking section`.

### Task 2: `MessageList` places the follow-up's Thinking in the previous balloon

**Files:**
- Modify: `frontend/src/blocks.ts` (`hasBubble`), `frontend/src/components/MessageList.tsx`
- Test: `frontend/src/blocks.test.ts`, `frontend/src/components/MessageList.test.tsx` (new `describe('MessageList follow-up thinking')`)

**Interfaces:**
- Consumes: Task 1.
- Produces: `hasBubble(parts: Part[]): boolean` in `blocks.ts` — true when `toBlocks` yields a bubble block (non-empty text, ui, notice, or a part with fallback text). `MessageList` computes `hostIndex` (index of the previous assistant message, or -1) per the Global Constraints rule and passes `<ThinkingProgress inline …/>` with the new reply's `splitTrailingReasoning` summary as `trailer` to it, or into its plain-text balloon; the new reply then renders no indicator.

- [ ] **Step 1: Failing tests** (history `[user, diagram-reply(text+ui), user follow-up, assistant streaming]`):
  - "shows the follow-up's Thinking inside the previous reply's last balloon": `thinking-indicator` is inside the last `message-balloon-assistant` before the follow-up; exactly one indicator; it precedes the follow-up user balloon in document order.
  - "shows the streamed reasoning title and tail there": reasoning part `**Reading** I check` → `thinking-title` "Reading" inside that balloon.
  - "leaves the previous balloon when the answer starts": new reply gets text `Hi` → no indicator in the previous balloon; `Thought for` row and `Hi` balloon after the follow-up.
  - "keeps the section in the previous balloon across a finished activity".
  - "keeps the standalone bubble on the first turn".
  - "keeps the standalone bubble when the previous reply ends with sources" ([text, sources]).
  - "hosts the section in the bubble after the sources" ([text, sources, ui, text]).
  - "hosts the section in a plain-text previous balloon".
  - "keeps the standalone bubble when the previous reply has no balloon" (empty content).
  - "renders history unchanged": same messages with `streaming={false}` → no indicator; previous balloon's text content equals the non-streaming render; the message objects passed in are deep-equal before and after render.
  - `hasBubble`: [] → false; [reasoning] → false; [reasoning, activity done] → false; [text ''] → false; [reasoning, text] → true; [ui] → true.
- [ ] **Step 2:** `npx vitest run src/parts.test.ts src/components/MessageList.test.tsx` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command and full `npx vitest run` → PASS.
- [ ] **Step 5:** Commit `fix: show a follow-up's thinking inside the previous reply's balloon`.

### Task 3: Keep the hosted Thinking section in view (option B)

**Files:**
- Modify: `frontend/src/components/MessageList.tsx` (ref on the hosted section; scroll effect)
- Test: `frontend/src/components/MessageList.scroll.test.tsx`

**Interfaces:**
- Consumes: Task 2's `hostIndex`.
- Produces: when a hosted section exists and `end.bottom - section.top + 16 > list.clientHeight` (both from `getBoundingClientRect`), `section.scrollIntoView({ block: 'start', behavior: 'instant' })` instead of the bottom scroll (section wrapper `hosted-thinking` has `scrollMarginTop: 16`); otherwise the bottom scroll as before. Re-pinning on later deltas only while the user has not scrolled away since the send (`followRef`, reset on send, cleared by a user scroll that is not ours).

- [ ] **Step 1: Failing tests** (mock `getBoundingClientRect`): "pins the section when it is above the list after a long follow-up" → last call on the section element `{ block: 'start', behavior: 'instant' }`; "does not pin it when it is already in view" → last call is the bottom `{ block: 'end' … }`; "does not re-pin the section after the user scrolled away".
- [ ] **Step 2:** `npx vitest run src/components/MessageList.scroll.test.tsx` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same → PASS; existing scroll tests unchanged.
- [ ] **Step 5:** Commit `fix: keep a follow-up's thinking in view above a long follow-up`.

### Task 4: e2e and docs

**Files:**
- Test: `e2e/tests/thinking.spec.ts` (new `describe('follow-up thinking in the previous balloon')`)
- Modify: `docs/superpowers/specs/2026-12-12-generative-ui-design.md` (Thinking bubble paragraph and ASCII sketch)

- [ ] **Step 1: e2e** — `/diagram` then `/muse`: indicator is a descendant of the diagram reply's last `message-balloon-assistant` and precedes the follow-up; `thinking-title` "Reading the question" there; after `First, the facts.` no indicator in that balloon, one `reasoning-row` "Thought for Ns" after the follow-up; at 375 px `scrollWidth === clientWidth` while reasoning streams and the indicator is in the viewport; `/grounded` then `/muse`: indicator not inside any balloon before the follow-up; `/table` then `/muse`: inside the table balloon; long follow-up (option B): indicator in the viewport.
- [ ] **Step 2:** Run `cd e2e && npx playwright test --project=dev tests/thinking.spec.ts` (Java from SDKMAN, unsandboxed) → write these before Task 2 Step 3 and confirm they FAIL on the diagram/table cases; PASS after Tasks 2–3.
- [ ] **Step 3:** Docs: describe the follow-up placement, host rule, grounded fallback and scroll.
- [ ] **Step 4:** Full gate: backend + frontend `npm run lint`, `npx tsc -b`, `npx vitest run`; `npx playwright test` (both projects).
- [ ] **Step 5:** Commit `test(e2e): cover follow-up thinking in the previous balloon` and `docs: …`; push, open PR "fix: show a follow-up turn's thinking inside the previous reply's balloon" with as-is/to-be images.
