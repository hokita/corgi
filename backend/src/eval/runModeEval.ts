import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { GoogleGenAI } from '@google/genai'
import { AgentLoop } from '../core/AgentLoop'
import { GeminiAdapter } from '../providers/gemini/GeminiAdapter'
import { GEMINI_CHAT_MODEL } from '../providers/gemini/config'
import { agentLoopOptions } from '../app'
import { enabledOutputModes } from '../ui/outputMode'
import { gridEntries, parseEvalArgs, promptTexts, unrunnableModes } from './evalCli'
import { TurnLineCapture, evalTurn, storedMessage } from './evalTurn'
import type { ModePrompt } from './evalTurn'
import { summarize } from './summarize'
import type { EvalRecord, SummarizeOptions } from './summarize'
import modePrompts from './modePrompts.json'

const SUMMARY_FILE = 'summary.json'

function apiKey(): string {
  const key = process.env.GEMINI_API_KEY
  if (!key) throw new Error('GEMINI_API_KEY is not set')
  return key
}

function dropLangfuseKeys(): void {
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('LANGFUSE_')) delete process.env[name]
  }
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(value, null, 1) + '\n')
}

function readRecords(outDir: string): EvalRecord[] {
  return readdirSync(outDir)
    .filter((file) => file.endsWith('.json') && file !== SUMMARY_FILE)
    .map((file) => JSON.parse(readFileSync(join(outDir, file), 'utf8')) as EvalRecord)
}

function report(records: EvalRecord[], outDir: string, options: SummarizeOptions = {}): void {
  const summary = summarize(records, options)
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

  if (command.kind === 'prompt-sizes') {
    const ai = new GoogleGenAI({ apiKey: apiKey() })
    for (const { mode, text } of promptTexts(
      command.modes,
      options.uiComponents ?? [],
      options.formats ?? {}
    )) {
      const counted = await ai.models.countTokens({ model: GEMINI_CHAT_MODEL, contents: text })
      console.log(JSON.stringify({ mode, chars: text.length, tokens: counted.totalTokens }))
    }
    return
  }

  const prompts = (modePrompts as ModePrompt[]).filter(
    (p) => command.promptIds.length === 0 || command.promptIds.includes(p.id)
  )
  const loop = new AgentLoop(new GeminiAdapter(apiKey()), options)
  const unrunnable = unrunnableModes(command.modes, loop)
  if (unrunnable.length > 0) {
    throw new Error(
      `Mode ${unrunnable.join(',')} would run as tools: set AGENT_MAX_STEPS and GENUI_UI_COMPONENTS`
    )
  }
  const capture = new TurnLineCapture()
  const log = console.log
  console.info = (...args: unknown[]) => capture.hook(String(args[0]))
  const records: EvalRecord[] = []
  for (let run = 1; run <= command.runs; run++) {
    for (const prompt of prompts) {
      const turns = await Promise.all(
        command.modes.map((mode) => evalTurn(loop, prompt, mode, `r${run}`, capture))
      )
      for (const record of turns) {
        writeJson(join(command.outDir, `${record.id}.${record.mode}.${record.run}.json`), record)
        const ui = record.message.parts.filter((p) => p.type === 'ui').length
        log(
          `${record.id} ${record.mode} ${record.run} ui=${ui} fallbacks=${record.metrics?.fallbacks ?? '?'}${record.error ? ` error=${record.error}` : ''}`
        )
      }
      records.push(...turns)
    }
  }
  writeJson(command.gridFile, gridEntries(records, prompts))
  report(records, command.outDir)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
