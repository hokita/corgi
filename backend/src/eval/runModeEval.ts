import { homedir } from 'node:os'
import { GeminiAdapter } from '../providers/gemini/GeminiAdapter'
import { createGeminiClient } from '../providers/gemini/client'
import { DEFAULT_GEMINI_MODELS } from '../providers/gemini/config'
import type { GeminiModels } from '../providers/gemini/config'
import { agentLoopOptions } from '../app'
import { enabledOutputModes } from '../ui/outputMode'
import { gridEntries, parseEvalArgs, promptTexts } from './evalCli'
import { storedMessage } from './evalTurn'
import type { ModePrompt } from './evalTurn'
import { apiKey, readRecords, writeJson } from './evalIo'
import type { PaidRun } from './evalIo'
import { report, runEval } from './runChatEval'
import { runReplay } from './runReplay'
import { spendLogPath } from './spendLog'
import modePrompts from './modePrompts.json'

function dropLangfuseKeys(): void {
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('LANGFUSE_')) delete process.env[name]
  }
}

function geminiPaidRun(models: Partial<GeminiModels>): PaidRun {
  return {
    logPath: spendLogPath(process.env, homedir()),
    adapter: () => new GeminiAdapter(apiKey(), { ...DEFAULT_GEMINI_MODELS, ...models }),
  }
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
    await runReplay(command, geminiPaidRun(command.models))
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

  await runEval(command, options, geminiPaidRun(command.models))
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
