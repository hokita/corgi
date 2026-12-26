# Answer-Writing Principles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline; the user asked for no other agents). Steps use checkbox (`- [ ]`) syntax for tracking.

**Status (2026-12-26):** Stage 1, plan only. Nothing is implemented. **Your decision:** approve the wording below, or change it, before Stage 2.

**Goal:** All three output modes (Tools, OpenUI Lang library, A2UI basic catalog) get the same 8-line block of answer-writing principles, exactly once, in the system prompt. No mode rule, component rule, example or format prompt changes.

**Architecture:** Add one exported constant, `ANSWER_PRINCIPLES`, to `backend/src/prompts/chat.ts`. Append it to `CHAT_SYSTEM_PROMPT` with `'\n\n'`. All three modes already share that constant, so no other file changes.

**Tech Stack:** TypeScript, vitest (backend). There is no frontend change.

**Spec:** The user's Stage 1 brief from 2026-12-26. There is no separate design doc: this plan holds the design, including the Approaches section.

## Global Constraints

- Branch `feat/answer-principles` in worktree `~/ghq/github.com/hokita/corgi-unslop`, created from `origin/main` at `22778f4`. Never touch the main checkout.
- No paid model calls. That rules out `npm run mode-eval`, rubric or comparison runs, live Gemini turns, dev-server chats and Gemini `countTokens`.
- No code comments and no lint or type suppressions.
- No UI change, so no as-is/to-be screenshots are needed.
- The PR description must contain the exact added wording. Workers never merge and never post GitHub comments.

## Where the prompt is built today (verified at `22778f4`)

| Mode | Assembly | What the model receives |
|---|---|---|
| All modes | `backend/src/core/AgentLoop.ts:168-173` | `` `The current date and time is ${currentJstDatetime()}. ` + CHAT_SYSTEM_PROMPT + formatPrompt `` |
| Tools | `AgentLoop.ts:169` gives `formatPrompt = ''`; `AgentLoop.ts:266` adds the render tools | date + `CHAT_SYSTEM_PROMPT`, plus render tool descriptions (`backend/src/core/renderTools.ts`) |
| OpenUI library (`GENUI_OPENUI_LIBRARY=chat`, `backend/src/app.ts:43`) | `openUILibraryFormat.prompt()`; rules at `backend/src/ui/formats/openuiLibrary.ts:29-33` | date + `CHAT_SYSTEM_PROMPT` + `\n\n` + library prompt |
| A2UI basic (`GENUI_A2UI_CATALOG=basic`, `app.ts:44`) | `a2uiAgentFormat.prompt()`; rules at `backend/src/ui/formats/a2uiAgent.ts:32-37` | date + `CHAT_SYSTEM_PROMPT` + `\n\n` + catalog prompt |

`CHAT_SYSTEM_PROMPT` is defined at `backend/src/prompts/chat.ts:1-2`, and its only importer is `AgentLoop.ts:11`. Appending the block to it reaches every mode once. The default OpenUI and A2UI formats (`openui.ts`, `a2ui.ts`) get it the same way. Two prompts stay unchanged: the suggestion-chip prompt (`backend/src/prompts/suggestions.ts`, a separate call) and the Hacker News format instructions, which arrive in a tool result.

## The wording to add

Placement: after the existing `CHAT_SYSTEM_PROMPT` text, separated by `\n\n`, before any format prompt.

```
How to write answers (a more specific instruction in this prompt, a tool description or a tool result takes precedence):
- Lead with the answer or conclusion when there is one, then the supporting detail.
- Make every sentence carry information: prefer the shorter answer, but never drop a fact, step or caveat the user needs.
- Prefer concrete facts (names, numbers, dates, versions, commands) over general statements.
- When the user faces a choice, recommend one option with the reason and the main trade-off.
- Say each point once: do not restate the question or repeat what you already said.
- After a web search, base claims on the results and name the source of key facts; never present as found what the results do not support.
- If something is unknown or uncertain, say so plainly instead of guessing.
```

How each line avoids clashing with an existing rule:

| Line | Possible clash | Why it holds |
|---|---|---|
| Header (precedence) | Mode rules, the Hacker News "format exactly per the instructions" rule, tool descriptions | Any more specific instruction wins, so the block never overrides a mode, component or tool-result format rule. |
| Lead with the conclusion | "Write a short sentence before the block" (`openuiLibrary.ts:31`, `a2uiAgent.ts:34`); brainstorming replies | The sentence before the block becomes the conclusion. "When there is one" leaves exploratory replies open, as `chat.ts` asks. |
| Density, never drop a caveat | "At most one short sentence after it" | A caveat can go in the lead sentence. If the two rules still collide, the header says the format rule wins. |
| Concrete facts | None | It adds no format requirement. |
| Recommend with reason and trade-off | Follow-up chips | Chips come from a separate call (`suggestions.ts`), and this line makes no mention of follow-ups. |
| Say each point once | "At most one short closing offer" (`chat.ts`); "do not repeat the block's data in your prose" (`openui.ts:111`) | It agrees with both and does not forbid the one allowed closing offer. |
| Ground in search results, name the source | "Link only to URLs that came from this turn's web search… Never invent a URL" | It asks for a source name, not a link, so the link rules are untouched. Trade-off: a name can repeat the source chips the UI already shows. "Key facts" limits that. |
| Say what is unknown | None | It matches the brief: no filling gaps. |
| Language | No language rule exists today | The block is English, like the rest of the prompt, but says nothing about the reply's language. Replies keep following the user's language, and English-mistake detection is unaffected. |

## Token cost

- Measured locally by character count, not a tokenizer. There is no tokenizer in the repo or on this machine, and Gemini `countTokens` was not called.
- Block: 811 characters, 141 words, 8 lines. Plus the `\n\n` separator.
- Estimate: about 190–205 tokens (811 / 4 chars per token = 203; 141 words × 1.33 = 188).
- Relative size: about +54% on the Tools system prompt (`CHAT_SYSTEM_PROMPT` is 1,496 characters), +5% in OpenUI library mode (format prompt 15,456 characters) and +3% in A2UI basic mode (format prompt 25,074 characters). The format-prompt sizes were measured with all five components enabled.

## Approaches

| Approach | Trade-off | Verdict |
|---|---|---|
| **A. Append `ANSWER_PRINCIPLES` to `CHAT_SYSTEM_PROMPT` in `chat.ts`** | One file. Every mode gets the block once by construction. | **Chosen** |
| B. Concatenate `ANSWER_PRINCIPLES` in `AgentLoop.ts:171` | Same result, but it edits the loop for a text change. | Rejected: no benefit over A |
| C. Add the block to each format prompt | Changes format prompts, which the brief forbids. Misses Tools mode or duplicates the block. | Rejected |

## Review Focus

1. **Block appears twice.** A future edit could also put it in a format prompt. The `appears exactly once` test checks every mode.
2. **An unintended prompt change slips in with this one.** The baseline snapshots are committed before the block (Task 1), so Task 2's snapshot diff must show only the added lines.
3. **Rule-vs-prompt parity breaks.** `backend/src/ui/ruleParity.test.ts`, `openuiLibrary.test.ts` and `a2uiAgent.test.ts` must stay green without edits.
4. **Snapshots go missing in CI.** vitest does not write new snapshots in CI, so the snapshot files must be committed.
5. **The date makes snapshots flaky.** The prompt starts with the current JST time, so the snapshot test pins it with `vi.setSystemTime`.

---

### Task 1: Pin today's assembled prompts with snapshots (no behavior change)

**Files:**
- Create: `backend/src/core/AgentLoop.prompt.test.ts`
- Create: `backend/src/core/__snapshots__/prompt.tools.txt`, `prompt.openui-library.txt`, `prompt.a2ui-basic.txt` (generated)

**Interfaces:**
- Produces: `async function assembledPrompt(mode: OutputMode): Promise<string>`, local to the test file. It runs one turn through `new AgentLoop(new ScriptedAdapter([[text('ok'), stepEnd()]]), opts).chatStream([], 'hi', vi.fn(), undefined, { outputMode: mode })`, with `opts = { webSearch: true, maxSteps: 5, uiComponents: ['table','chart','diagram','sequence','flashcards'], formats: { openui: openUILibraryFormat, a2ui: a2uiAgentFormat } }`. It returns the `system` of `adapter.requests[0]`, then `\n\n--- tools ---\n`, then one `name: description` line per entry in that request's `tools`.

- [ ] **Step 1:** Write `describe('assembled system prompt')` with `vi.useFakeTimers()` and `vi.setSystemTime(new Date('2026-06-27T10:00:00.000Z'))` in `beforeEach`, and `vi.useRealTimers()` in `afterEach`. Add `it.each(['tools','openui','a2ui'])` asserting `await expect(await assembledPrompt(mode)).toMatchFileSnapshot(`__snapshots__/prompt.${file}.txt`)`, where `file` is `tools`, `openui-library` or `a2ui-basic`.
- [ ] **Step 2:** Run `cd backend && npx vitest run src/core/AgentLoop.prompt.test.ts`. Expected: it writes 3 files and passes. Open each file and check: the Tools file has no format prompt and lists the render tools; the other two end with their format prompt and list no render tools.
- [ ] **Step 3:** Run it again. Expected: PASS with no file changes, which shows the output is deterministic.
- [ ] **Step 4:** Commit: `test: snapshot each mode's assembled system prompt`.

### Task 2: Add the answer-writing principles (red, then green)

**Files:**
- Modify: `backend/src/prompts/chat.ts:1-2`
- Modify: `backend/src/core/AgentLoop.prompt.test.ts`
- Update: the three snapshot files

**Interfaces:**
- Produces: `export const ANSWER_PRINCIPLES: string` in `backend/src/prompts/chat.ts`. It holds the exact 8 lines from "The wording to add", joined with `\n`. `CHAT_SYSTEM_PROMPT` becomes the existing text + `'\n\n' + ANSWER_PRINCIPLES`.

- [ ] **Step 1:** Add `it.each(modes)('contains the answer principles exactly once in %s mode')`. It asserts `prompt.split(ANSWER_PRINCIPLES).length - 1 === 1` and `prompt.split('How to write answers').length - 1 === 1`. Before the constant exists, define the expected text inline in the test, so the test fails on the assertion rather than on a missing import. In Step 3, swap it for the import.
- [ ] **Step 2:** Run `npx vitest run src/core/AgentLoop.prompt.test.ts`. Expected: the 3 new cases FAIL (count 0).
- [ ] **Step 3:** Implement `ANSWER_PRINCIPLES` and the append in `chat.ts`, and import it in the test.
- [ ] **Step 4:** Run the file again. Expected: the "exactly once" cases PASS and the snapshot cases FAIL with a diff.
- [ ] **Step 5:** Run `npx vitest run src/core/AgentLoop.prompt.test.ts -u`, then `git diff -- src/core/__snapshots__`. Expected: each file gains only the blank line and the 8 block lines, right after "…never write the same sentence twice in one reply." Any other hunk means a stop and an investigation.
- [ ] **Step 6:** Run `npx vitest run src/ui src/core`. Expected: all pass, including `ruleParity.test.ts`, `openuiLibrary.test.ts`, `a2uiAgent.test.ts` and `AgentLoop*.test.ts`, with no edits to them.
- [ ] **Step 7:** Commit: `feat: add answer-writing principles to the shared system prompt`.

### Task 3: Full verification, push and PR

- [ ] Backend: `npm run lint`, `npm run format:check`, `npx tsc --noEmit`, `npm test`. All must exit 0.
- [ ] Frontend (no change expected; run to confirm): `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`.
- [ ] Scripts: `node --test '.github/scripts/*.test.mjs'`, and the Python script tests and action-pin check as CI runs them (`.github/workflows/ci.yml:185-196`). Run `scripts/genui-metrics.sh` only with `--dry-run`, because it reads production logs.
- [ ] e2e: `cd e2e && npx playwright test`, outside the sandbox, with Java 25 from SDKMAN, after killing orphaned `cloud-firestore-emulator` processes. The e2e backend uses `StubModelAdapter` (`backend/src/index.e2e.ts:4`), so it makes no paid calls.
- [ ] Write the PR description with the documentation-principles skill. It must include the exact 8 added lines, the token estimate and its method, the snapshot diff summary, and the unverified-effect note below.
- [ ] Push `feat/answer-principles` and run `gh pr create --base main`. Do not merge and do not comment.

## Risk: what can't be verified without paid runs

- **Answer quality and length.** Unit tests show that the text reaches the model once in every mode. They cannot show that Gemini follows it, or that answers get shorter or better. Possible downsides that only live runs would show: answers that are too terse for brainstorming, source names that repeat the UI's source chips, and the lead-with-conclusion line competing with the format rules about the sentence before and after the block.
- **Measuring it later, within an approved budget:** run the existing `npm run mode-eval` (`backend/src/eval/runModeEval.ts`) on the same prompt set before and after, in all three modes. Compare reply character count, the rate of UI blocks that failed to decode (a check that the format rules still win), and a small rubric judged blind, A vs B: conclusion first, unsupported claims, explicit unknowns. A practical size is about 20 prompts × 3 modes × 2 variants = 120 turns, plus judge calls. Start this only after you approve the spend.
