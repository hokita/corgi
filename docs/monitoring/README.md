# genui monitoring

Every chat turn logs one `genui.turn` line, and every UI failure logs one `genui.block_failure` line. Both come from the default metrics sink (`backend/src/core/metrics.ts`) through `backend/src/log.ts`, which writes `severity`, `event` and every field at the top level. Cloud Run sends them to Cloud Logging as `jsonPayload`.

## `genui.turn` fields

| Field | Meaning |
|---|---|
| `mode`, `effectiveMode` | The output mode that ran. Equal to each other. |
| `requestedMode` | The mode the client asked for. It differs from `effectiveMode` when the server turned the request into `tools` (mode not enabled, legacy protocol, or the loop cannot run text modes). |
| `blocks`, `rendered` | UI blocks the model wrote, and components shown as UI. |
| `fallbacks` | Blocks shown as text instead: a notice, then the block's text version (OpenUI library and A2UI) or its source as code (other formats). |
| `failureCodes` | Every failure code, in order, including later failures in the same block. |
| `partialFailures` | Diagram, Sequence or Flashcards components that broke a rule inside a block that was still shown. They show a short notice and an outline instead, and are not fallbacks. Each also logs a `genui.block_failure` line with code `component_invalid`. |
| `overflow` | Valid components shown as text because the message already had the maximum number of UI parts. |
| `nearMissFences` | Blocks under a wrong fence tag (for example ```` ```openui ```` in OpenUI Lang mode, or ```` ```json ```` holding `createSurface`). They are shown as plain text and not counted in `blocks`. |
| `toolRenderCalls`, `toolInvalidCalls` | Tools mode render calls and the invalid ones. |

## Log-based metrics and dashboard

`scripts/genui-metrics.sh` creates or updates five log-based metrics from `docs/monitoring/genui-metrics/`:

| Metric | Kind | Labels |
|---|---|---|
| `genui_turns` | counter | `mode`, `requested_mode` |
| `genui_blocks` | distribution of `blocks` per turn | `mode` |
| `genui_fallbacks` | distribution of `fallbacks` per turn | `mode` |
| `genui_block_failures` | counter of blocks shown as text (every code but `component_invalid`) | `mode`, `code` |
| `genui_component_failures` | counter of `component_invalid` lines | `mode`, `component` |

```bash
scripts/genui-metrics.sh --project PROJECT_ID --dry-run
scripts/genui-metrics.sh --project PROJECT_ID
scripts/genui-metrics.sh --project PROJECT_ID --dashboard
```

`--dashboard` creates the dashboard in `docs/monitoring/genui-dashboard.json` (fallback rate per mode over 7 days, blocks, blocks shown as text by code, components that could not be shown by component, turns by mode). Run it once; running it again creates a second dashboard. Log-based metrics count only log lines written after they are created.

There is no alert. Check the dashboard weekly.
