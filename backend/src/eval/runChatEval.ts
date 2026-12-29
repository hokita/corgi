import { join } from 'node:path'
import { AgentLoop } from '../core/AgentLoop'
import type { AgentLoopOptions } from '../core/AgentLoop'
import { gridEntries, unrunnableModes } from './evalCli'
import type { EvalCommand } from './evalCli'
import { TurnLineCapture, evalTurn } from './evalTurn'
import type { ModePrompt } from './evalTurn'
import { evalSummary } from './runModels'
import type { EvalRecord, SummarizeOptions } from './summarize'
import { REFUSED_EXIT, STOPPED_EXIT, SUMMARY_FILE, approvedSpend, writeJson } from './evalIo'
import type { PaidRun } from './evalIo'
import { estimateUsd, turnBasis, turnCostUsd } from './cost'
import { runBatches } from './runBatches'
import { appendSpend } from './spendLog'
import modePrompts from './modePrompts.json'

type RunCommand = Extract<EvalCommand, { kind: 'run' }>

export function report(
  records: EvalRecord[],
  outDir: string,
  options: SummarizeOptions = {}
): void {
  const summary = evalSummary(records, options)
  writeJson(join(outDir, SUMMARY_FILE), summary)
  console.log(JSON.stringify(summary, null, 1))
}

function approved(command: RunCommand, prompts: ModePrompt[], logPath: string): boolean {
  const turnsPerMode = prompts.length * command.runs
  const estimate = estimateUsd(command.models, command.modes, turnsPerMode)
  return approvedSpend(
    logPath,
    {
      count: turnsPerMode * command.modes.length,
      basis: turnBasis(command.models),
      expectedUsd: estimate.expected,
      highUsd: estimate.high,
    },
    command.approveUsd
  )
}

function writeTurn(outDir: string, record: EvalRecord, log: typeof console.log): void {
  writeJson(join(outDir, `${record.id}.${record.mode}.${record.run}.json`), record)
  const ui = record.message.parts.filter((p) => p.type === 'ui').length
  log(
    `${record.id} ${record.mode} ${record.run} ui=${ui} fallbacks=${record.metrics?.fallbacks ?? '?'}${record.error ? ` error=${record.error}` : ''}`
  )
}

function promptBatches(
  command: RunCommand,
  prompts: ModePrompt[],
  loop: AgentLoop,
  capture: TurnLineCapture
): Array<() => Promise<EvalRecord[]>> {
  const runs = Array.from({ length: command.runs }, (_, i) => `r${i + 1}`)
  return runs.flatMap((run) =>
    prompts.map(
      (prompt) => () =>
        Promise.all(
          command.modes.map((mode) => evalTurn(loop, prompt, mode, run, capture, command.models))
        )
    )
  )
}

function reportStop(stoppedBy: EvalRecord, done: number, total: number): void {
  const { id, mode, run, errorStatus, suggestionErrorStatus } = stoppedBy
  const status = errorStatus ?? `${suggestionErrorStatus} (suggestion call)`
  console.error(
    `Stopped: HTTP ${status} at ${id} ${mode} ${run}, ${done} of ${total} turns done. The key is out of credit or rate-limited.`
  )
  process.exitCode = STOPPED_EXIT
}

export async function runEval(
  command: RunCommand,
  options: AgentLoopOptions,
  { logPath, adapter }: PaidRun
): Promise<void> {
  const prompts = (modePrompts as ModePrompt[]).filter(
    (p) => command.promptIds.length === 0 || command.promptIds.includes(p.id)
  )
  if (!approved(command, prompts, logPath)) {
    process.exitCode = REFUSED_EXIT
    return
  }
  const loop = new AgentLoop(adapter(), options)
  const unrunnable = unrunnableModes(command.modes, loop)
  if (unrunnable.length > 0) {
    throw new Error(
      `Mode ${unrunnable.join(',')} would run as tools: set AGENT_MAX_STEPS and GENUI_UI_COMPONENTS`
    )
  }
  const capture = new TurnLineCapture()
  const log = console.log
  const info = console.info
  console.info = (...args: unknown[]) => capture.hook(String(args[0]))
  const batches = promptBatches(command, prompts, loop, capture)
  const done: EvalRecord[] = []
  try {
    const outcome = await runBatches(batches, (turns) => {
      done.push(...turns)
      for (const record of turns) writeTurn(command.outDir, record, log)
    })
    writeJson(command.gridFile, gridEntries(outcome.records, prompts))
    report(outcome.records, command.outDir)
    if (outcome.stoppedBy) {
      reportStop(outcome.stoppedBy, outcome.records.length, batches.length * command.modes.length)
    }
  } finally {
    console.info = info
    const spent = done.reduce(
      (sum, r) => sum + turnCostUsd(command.models, r.mode, r.metrics, r.suggestionUsage),
      0
    )
    appendSpend(logPath, new Date(), spent, command.outDir)
    log(`Spent about $${spent.toFixed(2)} (logged to ${logPath})`)
  }
}
