import { homedir } from 'node:os'
import { join } from 'node:path'
import { AgentLoop } from '../core/AgentLoop'
import type { AgentLoopOptions } from '../core/AgentLoop'
import { GeminiAdapter } from '../providers/gemini/GeminiAdapter'
import { createGeminiClient } from '../providers/gemini/client'
import { DEFAULT_GEMINI_MODELS } from '../providers/gemini/config'
import { agentLoopOptions } from '../app'
import { enabledOutputModes } from '../ui/outputMode'
import { gridEntries, parseEvalArgs, promptTexts, unrunnableModes } from './evalCli'
import type { EvalCommand } from './evalCli'
import { TurnLineCapture, evalTurn, storedMessage } from './evalTurn'
import type { ModePrompt } from './evalTurn'
import { evalSummary } from './runModels'
import type { EvalRecord, SummarizeOptions } from './summarize'
import {
  REFUSED_EXIT,
  STOPPED_EXIT,
  SUMMARY_FILE,
  apiKey,
  approvedSpend,
  readRecords,
  writeJson,
} from './evalIo'
import { estimateUsd, turnBasis, turnCostUsd } from './cost'
import { runBatches } from './runBatches'
import { runReplay } from './runReplay'
import { appendSpend, spendLogPath } from './spendLog'
import modePrompts from './modePrompts.json'

type RunCommand = Extract<EvalCommand, { kind: 'run' }>

function dropLangfuseKeys(): void {
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('LANGFUSE_')) delete process.env[name]
  }
}

function report(records: EvalRecord[], outDir: string, options: SummarizeOptions = {}): void {
  const summary = evalSummary(records, options)
  writeJson(join(outDir, SUMMARY_FILE), summary)
  console.log(JSON.stringify(summary, null, 1))
}

async function main(): Promise<void> {
  dropLangfuseKeys()
  const enabled = enabledOutputModes(process.env.GENUI_OUTPUT_MODES)
  const command = parseEvalArgs(process.argv.slice(2), enabled, new Date())
  const options = agentLoopOptions(true)

  if (command.kind === 'summarize') {
    const records = readRecords(command.outDir)
    if (command.gridFile) {
      const rebuilt = records.map((r) => ({
        ...r,
        message: storedMessage(r.items, r.error, r.timing),
      }))
      writeJson(command.gridFile, gridEntries(rebuilt, modePrompts as ModePrompt[]))
    }
    report(records, command.outDir, { allowUnparsed: command.allowUnparsed })
    return
  }

  if (command.kind === 'replay') {
    await runReplay(command)
    return
  }

  if (command.kind === 'prompt-sizes') {
    const ai = createGeminiClient(apiKey())
    for (const { mode, text } of promptTexts(
      command.modes,
      options.uiComponents ?? [],
      options.formats ?? {}
    )) {
      const counted = await ai.models.countTokens({
        model: command.models.chat,
        contents: text,
      })
      console.log(JSON.stringify({ mode, chars: text.length, tokens: counted.totalTokens }))
    }
    return
  }

  await runEval(command, options)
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

async function runEval(command: RunCommand, options: AgentLoopOptions): Promise<void> {
  const prompts = (modePrompts as ModePrompt[]).filter(
    (p) => command.promptIds.length === 0 || command.promptIds.includes(p.id)
  )
  const logPath = spendLogPath(process.env, homedir())
  if (!approved(command, prompts, logPath)) {
    process.exitCode = REFUSED_EXIT
    return
  }
  const loop = new AgentLoop(
    new GeminiAdapter(apiKey(), { ...DEFAULT_GEMINI_MODELS, ...command.models }),
    options
  )
  const unrunnable = unrunnableModes(command.modes, loop)
  if (unrunnable.length > 0) {
    throw new Error(
      `Mode ${unrunnable.join(',')} would run as tools: set AGENT_MAX_STEPS and GENUI_UI_COMPONENTS`
    )
  }
  const capture = new TurnLineCapture()
  const log = console.log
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
    const spent = done.reduce(
      (sum, r) => sum + turnCostUsd(command.models, r.mode, r.metrics, r.suggestionUsage),
      0
    )
    appendSpend(logPath, new Date(), spent, command.outDir)
    log(`Spent about $${spent.toFixed(2)} (logged to ${logPath})`)
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
