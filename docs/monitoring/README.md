# genui monitoring

Every chat turn logs one `genui.turn` line, and every UI failure logs one `genui.block_failure` line. Cloud Run sends both to Cloud Logging as `jsonPayload`.

## `genui.turn` fields

| Field | Meaning |
|---|---|
| `mode`, `effectiveMode` | The output mode that ran. Equal to each other. |
| `requestedMode` | The mode the client asked for. It differs from `effectiveMode` when the server turned the request into `tools` (mode not enabled, legacy protocol, or the loop cannot run text modes). |
| `blocks`, `rendered` | UI blocks the model wrote, and components shown as UI. |
| `fallbacks` | Blocks that fell back to text with a notice. |
| `failureCodes` | Every failure code, in order, including later failures in the same block. |
| `overflow` | Valid components shown as text because the message already had the maximum number of UI parts. |
| `nearMissFences` | Blocks under a wrong fence tag (for example ```` ```openui ```` in OpenUI Lang mode, or ```` ```json ```` holding `createSurface`). They are shown as plain text and not counted in `blocks`. |
| `toolRenderCalls`, `toolInvalidCalls` | Tools mode render calls and the invalid ones. |

## Log-based metrics and dashboard

`scripts/genui-metrics.sh` creates or updates four log-based metrics from `docs/monitoring/genui-metrics/`:

| Metric | Kind | Labels |
|---|---|---|
| `genui_turns` | counter | `mode`, `requested_mode` |
| `genui_blocks` | distribution of `blocks` per turn | `mode` |
| `genui_fallbacks` | distribution of `fallbacks` per turn | `mode` |
| `genui_block_failures` | counter | `mode`, `code` |

```bash
scripts/genui-metrics.sh --project PROJECT_ID --dry-run
scripts/genui-metrics.sh --project PROJECT_ID
scripts/genui-metrics.sh --project PROJECT_ID --dashboard
```

`--dashboard` creates the dashboard in `docs/monitoring/genui-dashboard.json` (fallback rate per mode over 7 days, blocks, failures by code, turns by mode). Run it once; running it again creates a second dashboard. Log-based metrics count only log lines written after they are created.

There is no alert. Check the dashboard weekly.
