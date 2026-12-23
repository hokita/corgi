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
- `--prompt-sizes` prints `{mode, chars, tokens}` for each mode's UI prompt (Tools: the render tool specs).

A run writes:
- `backend/eval-out/<stamp>/<id>.<mode>.<run>.json`, one record per turn: items, the `genui.turn` line and the stored message.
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

Per mode: `turns`, `uiTurns`, `componentsPerTurn`, `distinctKinds`, `tableShare`, `blocks`, `fallbacks`, `fallbackRate`, `failureCodes`, `invalidCalls`, `overflow`, `nearMissFences`, the medians of steps, input and output tokens, first-UI and total ms, `interactiveTurns` (flashcards today), `linkTurns` (a UI part holds an https URL; today that is a table cell, shown as plain text, not a clickable link), `missingMetrics`, and `byPrompt`.
