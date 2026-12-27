# Cheap eval runs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make tests and tuning with `npm run mode-eval` cheap: 1 run on named prompts by default, an estimate before any paid call, an explicit approval of that estimate, caps, and a non-zero stop on 402/429.

**Architecture:** Three small pure modules (`cost.ts`, `approval.ts`, `spendLog.ts`) plus a stop rule in `evalTurn.ts`/`runModeEval.ts`. `runModeEval.ts` stays the only file that calls Gemini.

**Tech Stack:** TypeScript, vitest, tsx.

**Spec:** User decision 2026-12-27 (simplify D18). It replaces `2026-12-26-eval-budget-gate.md`, which was never merged.

## Global Constraints

- Caps (confirmed by the user 2026-12-27): $6 per run, $30 per calendar month (Asia/Tokyo), priced at $1.50 input / $7.50 output per 1M tokens. Thinking is billed as output. Any paid run still needs the printed estimate and an explicit `--approve-usd`.
- December 2026 starts at the $20.27 already spent (user decision 2026-12-27). The spend log was seeded on this machine with one line: `2026-12-26T00:00:00.000Z\t20.2700\tcarry: earlier comparison runs`.
- Unit tests only, with fakes. No paid model calls and no eval runs.
- No comments, no lint or type suppressions; knip must stay clean (no unused exports).

## Kept, and why (one line each)

| Piece | Why it makes runs cheaper or safer |
|---|---|
| `--runs` defaults to 1, `--prompts` required unless `--full-grid` | A tuning check drops from 99 turns ($3.27 expected) to a few |
| Estimate printed before any call | You see the price before paying it |
| `--approve-usd N`, refused if N < the high estimate | Nothing paid starts without an explicit approval of that price |
| Refuse if high > $6, or month + high > $30 | The caps |
| One appended line per run in `~/.corgi-eval/spend.tsv` | The smallest monthly record. It lives in the home folder because every PR has its own worktree, so a gitignored file inside one would restart the month on each branch. |
| Stop after the batch where a turn got 402 or 429, exit 3 | A dead key stops instead of running 99 turns and exiting 0 |

Dropped from D18: resume, reuse by fingerprint, the per-turn ledger, `run.json`/`partial.json`, and estimates from the ledger. Each adds machinery without making a single run cheaper.

## Tasks

- [ ] **1 CLI** (`evalCli.ts`): `--runs` default 1; `--prompts` required unless `--full-grid` (all prompts, 3 runs, not combinable with `--prompts`/`--runs`); `--approve-usd` parsed as a positive number. Tests: each refusal message, the defaults, `--full-grid`.
- [ ] **2 Cost** (`cost.ts`): `turnCostUsd(metrics)` at D18 prices; `estimateUsd(modes, turnsPerMode)` from R1d per-turn medians/p95 (tools 0.0337/0.0524, openui 0.0319/0.0558, a2ui 0.0336/0.0559); a turn without metrics costs the high rate.
- [ ] **3 Approval** (`approval.ts`): `estimateLines` (the printed estimate) and `refusal(...)`: missing approval, approval below the high estimate, high > $6, month + high > $30; compared in cents.
- [ ] **4 Spend log** (`spendLog.ts`): path (`EVAL_SPEND_LOG` overrides it), Asia/Tokyo month key, month total from the file text, one-line append.
- [ ] **5 Stop** (`evalTurn.ts`): record `errorStatus` from the provider error; `quotaStatus(records)` returns the first 402/429. `runModeEval.ts` stops after that batch, still writes the grid, summary and spend line, and exits 3.
- [ ] **6 Wire and verify** (`runModeEval.ts`): parse → estimate → print → refuse (exit 2) before the key is read → run → spend line. Run all suites, lint, typecheck, knip and builds; no eval run.
