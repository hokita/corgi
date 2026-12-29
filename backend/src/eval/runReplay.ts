import { homedir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_GEMINI_MODELS } from '../providers/gemini/config'
import { GeminiAdapter } from '../providers/gemini/GeminiAdapter'
import type { EvalCommand } from './evalCli'
import { REFUSED_EXIT, STOPPED_EXIT, apiKey, approvedSpend, readRecords, writeJson } from './evalIo'
import type { ModePrompt } from './evalTurn'
import { replayAll, replayCalls, replayEstimateUsd, replaySpentUsd, replaySummary } from './replay'
import type { ReplayResult } from './replay'
import { appendSpend, spendLogPath } from './spendLog'
import modePrompts from './modePrompts.json'

type ReplayCommand = Extract<EvalCommand, { kind: 'replay' }>

const REPLAY_BASIS = '1,500 / 100 tokens per call expected, 2,000 / 1,000 high'

function reportStop(stoppedBy: ReplayResult, done: number, total: number): void {
  const { id, mode, run, purpose, errorStatus } = stoppedBy
  console.error(
    `Stopped: HTTP ${errorStatus} at ${id} ${mode} ${run} ${purpose}, ${done} of ${total} calls done. The key is out of credit or rate-limited.`
  )
  process.exitCode = STOPPED_EXIT
}

export async function runReplay(command: ReplayCommand): Promise<void> {
  const calls = replayCalls(readRecords(command.inDir), modePrompts as ModePrompt[], command.modes)
  const estimate = replayEstimateUsd(calls.length)
  const logPath = spendLogPath(process.env, homedir())
  const approved = approvedSpend(
    logPath,
    {
      count: calls.length,
      unit: 'call',
      basis: REPLAY_BASIS,
      expectedUsd: estimate.expected,
      highUsd: estimate.high,
    },
    command.approveUsd
  )
  if (!approved) {
    process.exitCode = REFUSED_EXIT
    return
  }
  const adapter = new GeminiAdapter(apiKey(), { ...DEFAULT_GEMINI_MODELS, ...command.models })
  let results: ReplayResult[] = []
  try {
    const outcome = await replayAll(adapter, calls, command.models)
    results = outcome.results
    writeJson(join(command.outDir, 'replay.json'), results)
    const summary = {
      inDir: command.inDir,
      models: command.models,
      purposes: replaySummary(results),
    }
    writeJson(join(command.outDir, 'replay-summary.json'), summary)
    console.log(JSON.stringify(summary, null, 1))
    if (outcome.stoppedBy) reportStop(outcome.stoppedBy, results.length, calls.length)
  } finally {
    const spent = replaySpentUsd(results)
    appendSpend(logPath, new Date(), spent, command.outDir)
    console.log(`Spent about $${spent.toFixed(2)} (logged to ${logPath})`)
  }
}
