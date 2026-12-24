# Mode eval

A fixed set of 10 prompts (`backend/src/eval/modePrompts.json`) runs through the real `AgentLoop` and Gemini in each output mode. No Firestore, no Langfuse.

## Run

```bash
cd backend
AGENT_MAX_STEPS=5 GENUI_REASONING=true \
GENUI_UI_COMPONENTS=table,chart,diagram,sequence,flashcards GENUI_OUTPUT_MODES=openui,a2ui \
npm run mode-eval -- --runs 3
```

- `.env` needs only `GEMINI_API_KEY`. The runner drops every `LANGFUSE_*` variable before the turns start.
- `--modes tools,openui`, `--prompts P03,P04`, `--out DIR` and `--grid FILE` narrow a run.
- `--summarize DIR` rebuilds `summary.json` from the records in DIR.
- `GENUI_OPENUI_LIBRARY=chat` runs OpenUI with its own component library (one `openui` part per program) instead of corgi's five components.
- `--prompt-sizes` prints `{mode, chars, tokens}` for each mode's UI prompt (Tools: the render tool specs).

A run writes:
- `backend/eval-out/<stamp>/<id>.<mode>.<run>.json`, one record per turn: items, when each item arrived (`timing`, ms from the turn start, so reasoning durations survive a rebuild), the `genui.turn` line and the stored message.
- `backend/eval-out/<stamp>/summary.json`, per mode.
- `frontend/eval-data/<stamp>.json`, for the grid.

`eval-out/` and `eval-data/` hold reply text and are gitignored. Commit only summaries.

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

Per mode: `turns` (successful), `errors`, `uiTurns`, `componentsPerTurn`, `distinctKinds`, `tableShare`, `blocks`, `fallbacks`, `fallbackRate`, `failureCodes`, `invalidCalls`, `overflow`, `nearMissFences`, the medians of steps, input and output tokens, first-UI and total ms, `interactiveTurns` (flashcards today), `linkTurns` (a UI part holds an https URL; today that is a table cell, shown as plain text, not a clickable link), `missingMetrics`, and `byPrompt`.

For the §5 targets, where A2UI and OpenUI library answers are built from layout pieces:
- `medianContentKinds`: the median, over UI answers, of distinct component kinds in the answer, leaving out layout, plain text and icons (Row, Column, List, Card, Divider, Text, Icon, CardHeader, TextContent, MarkDownRenderer, Separator) and navigation (FollowUpBlock, decision 11).
- `medianContentKindsWithFollowUps`: the same median with FollowUpBlock counted, for information.
- `contentTableShare`: the table share of those content components.
- `contentTableShareWithFollowUps`: the same share with FollowUpBlock counted, for information.
- `inputTurns` (also per prompt): answers with an input (TextField, CheckBox, ChoicePicker, Slider, DateTimeInput, Input, TextArea, Select, RadioGroup, CheckBoxGroup), found inside OpenUI forms too. Buttons alone don't count.
- `medianInputTokensPerStep`: the median of each turn's input tokens divided by its steps.
