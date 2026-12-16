# A Reply's Thinking, Reasoning and Answer in One Balloon — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (native, in this session; no subagents). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every assistant reply renders as one new balloon below the user's message: it opens in the grey Thinking state (spinner, "Thinking…", reasoning title, 3-line tail), and when the answer starts the same balloon shows a collapsible "Thought for Ns" row with the answer streaming below it. #79's placement inside the previous reply is reverted.

**Architecture:** `blocks.ts` gains `toSegments(parts)`: it splits a reply only at `sources` parts; everything else (reasoning row, activity rows, text/ui/notice/fallback content) goes into balloon segments in stream order. `AssistantParts` renders each balloon segment as one `message-balloon-assistant` and takes an optional `thinking` node that it appends to the last balloon (or to a new balloon when the reply is empty or ends with sources). `MessageList` passes `<ThinkingProgress inline …/>` as `thinking` for the streaming reply that `awaitsContent`, and drops #79's host selection and option-B pin. Live and history-loaded replies go through the same code, so they look the same.

**Tech Stack:** React 19 + Tailwind (frontend), Vitest + Testing Library, Playwright e2e against the stub model adapter.

**Spec:** the request in this session (defaults 1–7, summarised under Global Constraints); background: `docs/superpowers/plans/2026-12-16-thinking-bubble-reasoning.md` (#76), `docs/superpowers/plans/2026-12-16-followup-thinking-in-balloon.md` (#79, superseded), `docs/superpowers/specs/2026-12-12-generative-ui-design.md` (bubble rule #68, Thinking bubble).

## As-is / to-be

Images: `/tmp/corgi-reply-balloon/img/{asis,tobe}-{phone,desktop}-N-*.png` (phone 390×844, desktop 1280×800, stub model, after a `/diagram` reply). As-is is ab2deb8 (the build in production). To-be is a throwaway prototype (`/tmp/corgi-reply-balloon/prototype.diff`). Side by side: `/tmp/corgi-reply-balloon/plan.html`. On approval the images move to `docs/superpowers/plans/images/2026-12-16-reply-balloon/`.

| # | State | As-is (ab2deb8) | To-be |
|---|---|---|---|
| 1 | Follow-up just sent | divider + "Thinking…" at the bottom of the diagram balloon, above the follow-up | new balloon under the follow-up: "⟳ Thinking…" |
| 2 | Reasoning streams | title + tail inside the diagram balloon | title + tail inside the new balloon |
| 3 | Answer started | "Thought for Ns" row, "✓ Searched the web" row and the answer bubble as three separate things | one balloon: Thought row, activity row, answer |
| 4 | Later step thinks (multi-step) | separate grey Thinking bubble below the answer bubble | same balloon: divider, then Thinking + "Wrapping up" tail at its bottom |
| 5 | Done | Thought row + activity row + answer bubble | one balloon; Thought row expands inside it |
| 6 | First turn | standalone Thinking bubble, then separate rows + bubble | same one-balloon flow as follow-ups |
| 7 | Grounded (`/grounded-chart`, `/grounded`) | rows + bubble, sources, chart bubble | balloon (Thought, Searched, grounded text) ends; chips + Google Suggestions outside; chart + closing text in a continuation balloon |
| 8 | Long follow-up (phone) | option-B pin: Thinking section pinned to the top, follow-up's end below the fold | normal bottom follow: end of the follow-up and the Thinking balloon in view |
| 9 | History-loaded chat | rows + bubble | identical to live "done" |

## Decisions (defaults 1–7; say if you disagree)

1. **Revert #79.** Remove `hostBubbleIndex`, `hasBubble`, `followUpHostIndex`, `hostsThinking`, the `trailer` prop, the `hosted-thinking` wrapper and the option-B pin with their tests. Nothing about a new turn renders inside an earlier message.
2. **One balloon per reply.** Balloon = existing assistant style (`bg-gray-200`, `rounded-[18px_18px_18px_4px]`). Thinking state = `ThinkingProgress inline` (no own background). When it is the first thing in the balloon it has no divider; after earlier content it has `border-t border-gray-300 pt-2`. When the answer starts, the trailing reasoning becomes the existing `ReasoningRow` ("Thought for Ns ›", expands inside the balloon).
3. **Every turn and history.** The first turn uses the same balloon; history renders the same parts the same way. No reason found to differ: a separate first-turn style would make the same reply look different depending on its position.
4. **Multi-step.** Activity rows (single or "Used N tools" group) and the Thought row are rows inside the balloon, in stream order; later-step reasoning folds into the one Thought row (`foldReasoning`, unchanged); a later step's Thinking renders at the bottom of the balloon. A running activity still replaces the Thinking section (`awaitsContent` unchanged).
5. **Grounding.** The balloon ends at a `sources` part; chips + `SearchSuggestions` render outside any balloon, directly after the grounded text; anything after them (chart, closing text, a later step's Thinking) goes into a continuation balloon. Nothing goes between the grounded text and its Suggestions or inside Google's widget. No compliant single-balloon layout exists: putting the chips inside the grey balloon would place Google's widget inside our container and put later content between parts of one answer.
6. **Scrolling.** Revert to the bottom follow and stop yanking: on send, scroll instantly to the bottom (always); on streamed updates, scroll smoothly to the bottom only while the user is at the bottom (`atBottomRef`, 40 px, already used by the viewport re-pin). This removes the pre-#79 behaviour where every delta scrolled back down even after the user scrolled up. A long follow-up keeps its end and the Thinking balloon in view.
7. **Unchanged:** stop/error/completion (`finishOpenParts`; stopped replies keep a Thought row and the partial answer in one balloon; a reply stopped before any part renders nothing), `role="status"` only on the label, reasoning text outside live regions, reduced motion via the FontAwesome spinner, copy button and suggestion buttons below the balloon, plain-text messages (no rich parts) as one markdown balloon.

## Global Constraints

- One assistant reply = one balloon, split only at `sources` parts; never render a new turn inside an earlier message.
- Nothing between grounded text and its Search Suggestions, nothing inside Google's widget.
- `role="status"` (polite) only on the Thinking label; reasoning title/tail outside any live region.
- Streamed updates never scroll after the user scrolls more than 40 px away from the bottom; a send always scrolls to the bottom.
- No page-level horizontal scroll at 375/390 px; desktop 1280.
- No code comments; no lint/type suppressions.

## Review Focus

- Reply stopped after reasoning only (parts = [reasoning with durationMs]): one balloon with only the Thought row, no Thinking. → Task 2 test "keeps a Thought-only balloon after a stop".
- Reply whose stream starts with a tool before any reasoning (activity, reasoning, text): rows stay in stream order inside one balloon. → Task 1 test "keeps stream order inside the balloon".
- Later step thinks right after a grounded sources part: Thinking opens a continuation balloon after the Suggestions, never inside the earlier balloon. → Task 1 test "puts thinking after sources in a new balloon".
- User scrolls up while reasoning streams: no smooth scroll back on later deltas; a new send still scrolls down. → Task 3 tests.
- Older history message with only `content` (no parts): unchanged single markdown balloon, no empty balloon for an empty interrupted reply. → existing tests "renders no bubble or copy button for an empty interrupted or failed reply" stay green.

---

### Task 1: `toSegments` and one-balloon `AssistantParts`

**Files:**
- Modify: `frontend/src/blocks.ts` (add `toSegments`, remove `hostBubbleIndex`, `hasBubble`)
- Modify: `frontend/src/components/AssistantParts.tsx` (`thinking` prop replaces `trailer`; render segments)
- Modify: `frontend/src/components/ThinkingProgress.tsx` (inline divider only when not first child)
- Test: `frontend/src/blocks.test.ts`, `frontend/src/components/AssistantParts.test.tsx`, `frontend/src/components/ThinkingProgress.test.tsx`

**Interfaces:**
- Produces: `type BalloonItem = { kind: 'activities'; parts: ActivityPart[] } | { kind: 'content'; parts: Part[] } | { kind: 'reasoning'; part: ReasoningPart }`; `type Segment = { kind: 'balloon'; items: BalloonItem[] } | { kind: 'sources'; part: SourcesPart }`; `toSegments(parts: Part[]): Segment[]` (built from `toBlocks`). `AssistantParts({ parts: Part[]; thinking?: ReactNode })`: each balloon segment → one `message-balloon-assistant` (full width when it holds a ui part); `thinking` is the last child of the last balloon, or of a new balloon when there is none after the last sources. `ThinkingProgress({ step, reasoning, inline })` unchanged signature.

- [ ] **Step 1: Failing tests.** Replace `describe('hostBubbleIndex')`, `describe('hasBubble')` and `describe('AssistantParts trailer')` with:
  - `toSegments`: [reasoning, activity, text] → one balloon with items `['reasoning','activities','content']`; [text, sources, ui, text] → `['balloon','sources','balloon']`; [text, sources] → `['balloon','sources']`; [] → `[]`; "keeps stream order inside the balloon": [activity, reasoning, text] → items `['activities','reasoning','content']`.
  - `AssistantParts`: "puts the Thought row, activity and answer in one balloon" ([reasoning 2000 ms, activity done, text 'Hi']) → one `message-balloon-assistant` containing `reasoning-row` "Thought for 2s", `activity-row` and "Hi"; "puts thinking at the bottom of the balloon" (`thinking={<span>T</span>}` with [text]) → T is the last child of the only balloon; "opens a balloon for thinking on an empty reply" ([] + thinking) → one balloon containing T; "puts thinking after sources in a new balloon" ([text, sources] + thinking) → two balloons, T in the second, sources between them in document order; grounded split keeps chips + Suggestions outside every balloon.
  - Rewrite the old split tests to the new rule: "renders separate text parts as separate balloons" → "keeps text, an activity and text in one balloon" (1 balloon); "splits the bubble at activity and reasoning rows" → "keeps activity and reasoning rows inside the balloon"; "still splits at activity and sources rows" → "splits only at sources"; "renders parts in order: activity row before the answer balloon" → activity row precedes the text inside the same balloon.
  - `ThinkingProgress inline`: as the only child of a wrapper → no `border-t` in effect (class uses `[&:not(:first-child)]:border-t`); `getByRole('status')` text "Thinking…".
- [ ] **Step 2:** `cd frontend && npx vitest run src/blocks.test.ts src/components/AssistantParts.test.tsx src/components/ThinkingProgress.test.tsx` → FAIL.
- [ ] **Step 3:** Implement per Interfaces. Rows keep their current `ROW` classes.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `fix: render a reply's rows and answer in one balloon, split only at sources`.

### Task 2: `MessageList` gives the waiting reply its own balloon

**Files:**
- Modify: `frontend/src/components/MessageList.tsx`
- Test: `frontend/src/components/MessageList.test.tsx` (replace `describe('MessageList follow-up thinking')`; update `describe('MessageList thinking indicator')`)

**Interfaces:**
- Consumes: Task 1.
- Produces: for the last assistant message while `streaming && awaitsContent(m)`, `MessageList` renders `<AssistantParts parts={rest} thinking={<ThinkingProgress inline step={currentStep} reasoning={thinking} />} />` where `{rest, thinking} = splitTrailingReasoning(m.parts ?? [])`, even when `rest` is empty. Standalone (non-inline) `ThinkingProgress` is no longer rendered by `MessageList`.

- [ ] **Step 1: Failing tests** (history `[user, diagram reply (text+ui), user follow-up, assistant streaming]` unless noted):
  - "opens a new balloon below the follow-up": `thinking-indicator` is inside a `message-balloon-assistant` that follows the follow-up's `message-balloon-user` in document order; the diagram balloon contains no indicator.
  - "shows the reasoning title and tail in that balloon": `**Reading** I check` → `thinking-title` "Reading" inside it.
  - "turns the same balloon into Thought row + answer": add text `Hi` with reasoning `durationMs: 2000` → no indicator; the last balloon contains "Thought for 2s" then "Hi"; exactly one balloon after the follow-up.
  - "shows a later step's thinking at the bottom of the balloon": [reasoning done, text 'First', activity done, reasoning streaming] → indicator is the last element inside the balloon that holds "First"; one Thought row.
  - "uses the same balloon on the first turn" (`[user, assistant streaming]`).
  - "keeps a Thought-only balloon after a stop": `streaming={false}`, parts `[reasoning durationMs 0]` → one balloon with "Thought for 1s", no indicator.
  - "renders history the same as the finished live reply": same parts with `streaming={false}` → `innerHTML` of the message list equals the live render after completion.
  - Update #76 tests: "replaces the bubble with the Thought row once the answer starts" and "shows a later step's reasoning in the bubble below the earlier answer" assert inside one balloon; "gives way to a running activity row…" asserts the running row inside the balloon and no indicator.
- [ ] **Step 2:** `npx vitest run src/components/MessageList.test.tsx` → FAIL.
- [ ] **Step 3:** Implement; delete `followUpHostIndex`, `hostsThinking`, `hostedThinking`.
- [ ] **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** Commit `fix: show a reply's thinking, reasoning and answer in one new balloon`.

### Task 3: Bottom follow without yanking; drop option B

**Files:**
- Modify: `frontend/src/components/MessageList.tsx` (scroll effect; remove `sectionRef`, `listRef`, `followSectionRef`, `pinnedTopRef`, `PIN_MARGIN_PX`)
- Test: `frontend/src/components/MessageList.scroll.test.tsx` (delete `describe('MessageList follow-up thinking scroll')`)

- [ ] **Step 1: Failing tests:** "does not follow streamed content after the user scrolled up" (`scrolledUp(list)` then rerender with more text → no new `scrollIntoView` call); "scrolls to the bottom on send even after the user scrolled up" → last call `{ block: 'end', behavior: 'instant' }`; "follows again once the user is back at the bottom". Existing tests in `describe('MessageList scrolling')` stay.
- [ ] **Step 2:** `npx vitest run src/components/MessageList.scroll.test.tsx` → FAIL (first test).
- [ ] **Step 3:** In the effect: if not sent and `!atBottomRef.current`, return; else `bottomRef.current?.scrollIntoView({ block: 'end', behavior: sent ? 'instant' : 'smooth' })`.
- [ ] **Step 4:** Same → PASS; `npx vitest run` → PASS.
- [ ] **Step 5:** Commit `fix: follow a streaming reply only while the user is at the bottom`.

### Task 4: e2e, docs, gate, PR

**Files:**
- Test: `e2e/tests/thinking.spec.ts` (replace `describe('follow-up thinking in the previous balloon')` with `describe('one balloon per reply')`), and every spec that asserts `message-balloon-assistant` text or counts (`activity`, `bubble`, `chat`, `charts`, `diagrams`, `flashcards`, `history`, `multistep`, `reasoning-sources`, `sequences`, `stop`, `tables`): where a balloon now also holds rows, assert the answer with `getByTestId('assistant-text')` / `toContainText`, and balloon counts per the new rule.
- Modify: `docs/superpowers/specs/2026-12-12-generative-ui-design.md` (bubble rule, Thinking bubble paragraph and ASCII sketch), `docs/superpowers/specs/2026-12-13-generative-ui-design.html` (same wording), `docs/superpowers/plans/2026-12-16-followup-thinking-in-balloon.md` (note at the top: superseded by this plan).

- [ ] **Step 1: e2e** (written before Task 2 Step 3; they FAIL on ab2deb8 behaviour):
  - follow-up after `/diagram` then `/muse`: indicator inside a balloon after the follow-up, not in the diagram balloon; title "Reading the question" there; after "First, the facts." the same balloon (count of balloons after the follow-up = 1) holds the Thought row, "Searched the web" and the text; later step "Wrapping up" inside it; done: Thought row expands inside it.
  - first turn `/muse`: same assertions.
  - grounded `/grounded-chart`: first balloon holds Thought row, activity, grounded text; `sources` is not inside any balloon and is followed by the balloon with the chart and "Tokyo rose fastest."; the Suggestions element is the next sibling block after the grounded balloon.
  - long follow-up on a 390×844 phone: indicator in the viewport and the end of the follow-up in the viewport; `scrollWidth === clientWidth` at 375 px.
  - stop while reasoning (`/muse`, stop): one balloon with "Thought for" and no indicator; after reload the same.
  - history: finish `/diagram` + `/muse`, New chat, open it from the drawer → balloon structure equal to the live done state.
- [ ] **Step 2:** `cd e2e && npx playwright test --project=dev` (Java via SDKMAN, unsandboxed, orphaned Firestore emulator killed) → PASS.
- [ ] **Step 3:** Docs as listed; move images into `docs/superpowers/plans/images/2026-12-16-reply-balloon/` (as-is from this plan, to-be retaken from the final build with the capture script).
- [ ] **Step 4:** Full gate: backend and frontend `npm run lint`, `npx tsc -b` (frontend) / `npx tsc --noEmit` (backend), `npx vitest run`; `npx playwright test` (both projects).
- [ ] **Step 5:** Commit `test(e2e): one balloon per reply` and `docs: one balloon per reply, supersede #79 placement`; push; PR to main "fix: show a reply's thinking, reasoning and answer in one new balloon" with as-is/to-be images. No merge, no GitHub comments.
