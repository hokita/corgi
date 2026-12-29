# Mode eval

A fixed set of 11 prompts (`backend/src/eval/modePrompts.json`) runs through the real `AgentLoop` and Gemini in each output mode. No Firestore, no Langfuse. The UI-turn target (≥ 90 %) counts the prompts marked `uiSuited`: every prompt except P10, so P01–P09 and P11 (user decision 2026-12-27).

## Run

```bash
cd backend
AGENT_MAX_STEPS=5 GENUI_REASONING=true \
GENUI_UI_COMPONENTS=table,chart,diagram,sequence,flashcards GENUI_OUTPUT_MODES=openui,a2ui \
npm run mode-eval -- --prompts P03,P04 --modes openui
```

- Every run prints its estimate (R1d per-turn median and p95) and this month's spend, then refuses (exit 2) until it is rerun with `--approve-usd` at or above the high estimate.
- Caps: $6 per run and $30 per calendar month (Asia/Tokyo). A run above either is refused even when approved.
- Prices: `MODEL_PRICES` in `backend/src/eval/cost.ts`, standard paid-tier USD per 1M input / output tokens from [ai.google.dev pricing](https://ai.google.dev/gemini-api/docs/pricing), checked 2026-12-29:

  | Model | Input | Output |
  |---|---|---|
  | `gemini-3.6-flash`, `gemini-3.8-flash`, `gemini-helium` | $1.50 | $7.50 |
  | `gemini-3.5-flash-lite` | $0.30 | $2.50 |
  | `gemini-2.5-flash-lite` | $0.10 | $0.40 |

  3.6 and 3.8 Flash have an introductory $0.75 / $3.75 until 2026-12-31; the table keeps the standard rate, so December runs are overstated. A model flag naming a model with no entry is refused: add its line first.
- Estimate: the R1d per-turn costs were measured on `gemini-3.6-flash`. For other models they are scaled by the larger of the input and output price ratios of the dearer of the chat and suggestion models. When the chat model is not `gemini-3.6-flash` the estimate line says so: that model may use more tokens per turn, so "high" is not an upper bound for it.
- Spend logged: each turn's answer tokens at the chat model's rate, its suggestion call at the suggestion model's rate, and a step or suggestion call with no usage at the scaled high per-turn rate.
- `--runs` defaults to 1 and `--prompts` is required. `--full-grid` runs every prompt 3 times (for switch-on decisions).
- A 402 or 429, from an agent step or the suggestion call, stops the run after that prompt and exits 3.
- Spend: one line per run (`<ISO time>\t<USD>\t<run folder>`) in `~/.corgi-eval/spend.tsv`, shared by every worktree; `EVAL_SPEND_LOG` overrides the path. Spend from before the log existed goes in as one carry line, for example the $20.27 for December 2026: `2026-12-26T00:00:00.000Z\t20.2700\tcarry: earlier comparison runs`.
- `.env` needs only `GEMINI_API_KEY`. The runner drops every `LANGFUSE_*` variable before the turns start.
- `--modes tools,openui`, `--out DIR` and `--grid FILE` narrow a run.
- `--chat-model ID` and `--suggestion-model ID` run another model than `backend/src/providers/gemini/config.ts` (defaults: `gemini-3.6-flash`, `gemini-2.5-flash-lite`). `--chat-model` also sets the model `--prompt-sizes` counts with. Each record and `summary.json` keep the models.
- `--summarize DIR` rebuilds `summary.json` from the records in DIR. It refuses a folder whose records ran on different models.
- `GENUI_OPENUI_LIBRARY=chat` runs OpenUI with its own component library (one `openui` part per program) instead of corgi's five components.
- `--prompt-sizes` prints `{mode, chars, tokens}` for each mode's UI prompt (Tools: the render tool specs).

A run writes:
- `backend/eval-out/<stamp>/<id>.<mode>.<run>.json`, one record per turn: items, when each item arrived (`timing`, ms from the turn start, so reasoning durations survive a rebuild), the `genui.turn` line and the stored message.
- `backend/eval-out/<stamp>/summary.json`: `{ models, modes }`, with one entry per mode in `modes`. Folders from before 2026-12-29 have no `models`.
- `frontend/eval-data/<stamp>.json`, for the grid.

`eval-out/` and `eval-data/` hold reply text and are gitignored. Commit only summaries.

## Title and suggestion replay

Sends the final turns stored in a run folder to a title model and a suggestion model, with the requests production builds (`titleRequest`, `suggestionRequest`). Run it once per model arm:

```bash
cd backend
npm run mode-eval -- --replay eval-out/<stamp> --modes tools \
  --title-model gemini-3.5-flash-lite --suggestion-model gemini-3.5-flash-lite
```

| | |
|---|---|
| Calls | 1 title (from the prompt) + 1 suggestion set (prompt + stored reply) per turn of `--modes` (default: every mode). Turns with an `error` or an empty reply are skipped. A full grid in one mode is 11 prompts × 3 runs = 66 calls. No matching turn stops with "No turns to replay in DIR for modes X" (exit 1) before the estimate. |
| Defaults | the production title and suggestion models in `config.ts` (`gemini-2.5-flash-lite`). `--chat-model`, `--prompts`, `--runs`, `--full-grid` and `--grid` are refused: a replay sends every stored turn of `--modes`. |
| Gate | the same $6 run cap, $30 month cap, `--approve-usd` and spend log as a run. The estimate is 1,500 / 100 tokens per call expected and 2,000 / 1,000 high, each call at its own model's price from `MODEL_PRICES`. Spend is logged from the usage each call reports at that model's price, and a call with no usage at its high rate. |
| Stops | at the first 402 or 429 (exit 3). |
| Timeout | a suggestion call is aborted at production's `SUGGESTION_TIMEOUT_MS` (5 s), through the same `suggestionDeadline`, and recorded as invalid with error `SuggestionTimeout`; production shows no suggestions then. Title calls have no timeout, as in production. |
| Writes | `eval-out/replay-<stamp>/replay.json`: every call, with `valid`, the title or suggestions as the UI would show them, usage and error class. `replay-summary.json`: `calls`, `valid` and `errors` per purpose and model. `--out DIR` overrides the folder; the `--replay` folder itself is refused, since `--summarize` would read the two files as turn records. |
| Valid | a title is a non-empty `title` string; suggestions are a `suggestions` array of strings (an empty list is valid, as the prompt allows it). |

Language and preference are read by hand from `replay.json`, side by side across the two arms.

## Grid and rubric

`cd frontend && npm run dev`, then open `/eval.html?grid=<stamp>&run=r1`. Add `&blind=1` to hide the mode names and shuffle the columns; the key is folded at the bottom. Each column is 390 px wide and shows the real chat components.

Score each column 1–5 on:
1. **Fit:** the components suit the content.
2. **Readability at 390 px.**
3. **Completeness:** nothing the prompt asked for is lost (links, all items).
4. **Actionability:** the user can answer or act where the prompt invites it.
5. **Polish:** consistent with corgi, nothing broken.

## Summary fields

Turns are grouped by the mode that ran (`effectiveMode` in the `genui.turn` line). The runner refuses a text mode the loop would run as Tools (no `AGENT_MAX_STEPS` or `GENUI_UI_COMPONENTS`), and `mismatchedTurns` counts any turn whose requested mode still differs from the one that ran. Turns that threw (`error` in the record, e.g. a rate limit) are counted in `errors` and left out of every other number.

Per mode: `turns` (successful), `errors`, `uiTurns`, `componentsPerTurn`, `distinctKinds`, `tableShare`, `blocks`, `fallbacks`, `fallbackRate`, `failureCodes`, `invalidCalls`, `overflow`, `nearMissFences`, the medians of steps, input and output tokens, first-UI and total ms, `interactiveTurns` (answers with flashcards or a form; follow-ups and links never count), `linkTurns` (a UI part holds an https URL; today that is a table cell, shown as plain text, not a clickable link), `missingMetrics`, and `byPrompt`.

For the §5 targets, where A2UI and OpenUI library answers are built from layout pieces, content kinds come from one allow-list, `COMPONENT_ROLES` in `backend/src/eval/contentKinds.ts` (decision 15). It gives every component of every mode a role: content (with a kind shared across modes: table, chart, list, steps, callout, tags, diagram, sequence, flashcards), part (a piece of its parent, such as Col or Series), input-form, layout, follow-up, link, or "by action" for buttons. A test fails for any OpenUI library component, A2UI catalog component or Tools component that has no role, so a new component must be classified before CI passes.

- A form counts once: Form, FormControl, every input and option, and a submit button are one `form` kind, in every mode. An A2UI Button is a submit when its event binds a data-model path; an OpenUI Button or Buttons inside a Form is part of the form.
- Follow-ups never count: FollowUpBlock and FollowUpItem (no longer offered since PR-FU; older records hold them), an OpenUI Button or Buttons outside a Form that is not a link, and an A2UI Button whose event binds no data. Links (an `@OpenUrl` or `openUrl` button) never count either. Tabs and Accordion are layout; their content counts.
- Kinds are shared across modes: OpenUI BarChart, LineChart and PieChart and A2UI Chart are all `chart`; OpenUI ListBlock and A2UI List are both `list`.
- A chart that repeats a table counts as the table (decision 16). With one power-of-ten scale for the whole chart, it repeats a table in the same answer when either (a) every point's label matches a row and another cell of that row holds the value, or (b) for each series, one row holds every point's value in the column whose header matches the point's label. Labels match when, ignoring case, spacing and parenthesised parts, one label's words start the other's ("Tokyo" and "Tokyo (23 Wards)"). A value matches a cell within 1 %, or within the rounding the chart shows (half a unit of its last decimal, after scaling), or inside a range the cell gives ("¥80,000 – ¥110,000").
- A component the role table does not know is never counted; it is listed in `unclassifiedComponents`.

Fields:

- `medianContentKinds`: the median, over UI answers, of distinct content kinds in the answer.
- `contentTableShare`: the share of content instances that are tables (a repeating chart counts as a table; each form counts once).
- `followUpTurns`, `chartRepeatsTableTurns`: answers with a follow-up, and answers with a chart that repeats a table, for information.
- `staleArgumentTurns`: answers whose OpenUI program parses only with argument type mismatches, because a component's signature changed after the run (P-O moved RadioItem and CheckBoxItem `description` last). The tree is complete, so its components are counted.
- `unparsedUiTurns`: a UI block that would not render (an OpenUI program with a syntax error, an unresolved reference or cut off; an A2UI surface the validator rejects) makes `--summarize` fail and name the answer, never score it 0. `--allow-unparsed` leaves such answers out of every number and counts them here.
- Only what renders counts: OpenUI nodes reachable from root, and A2UI components reachable from root, with each List template counted once per item of its bound array (none for an empty array).
- `inputTurns` (also per prompt): answers with an input (TextField, CheckBox, ChoicePicker, Slider, DateTimeInput, Input, TextArea, Select, RadioGroup, CheckBoxGroup), found inside OpenUI forms too. Buttons alone don't count.
- `medianInputTokensPerStep`: the median of each turn's input tokens divided by its steps.
