import { resolve } from 'node:path'
import type { AIProvider, UiComponent } from '../providers/AIProvider'
import { RenderSession } from '../core/renderTools'
import type { Part } from '../core/parts'
import type { OutputFormat } from '../ui/formats/types'
import { OUTPUT_MODES } from '../ui/outputMode'
import type { OutputMode } from '../ui/outputMode'
import type { ModePrompt } from './evalTurn'
import type { EvalRecord } from './summarize'
import type { EvalModels } from './runModels'
import { DEFAULT_GEMINI_MODELS } from '../providers/gemini/config'
import type { GeminiModels } from '../providers/gemini/config'
import { hasPrice } from './cost'

const DEFAULT_RUNS = 1
const FULL_GRID_RUNS = 3

export type EvalCommand =
  | {
      kind: 'run'
      modes: OutputMode[]
      runs: number
      promptIds: string[]
      outDir: string
      gridFile: string
      models: EvalModels
      approveUsd?: number
    }
  | { kind: 'prompt-sizes'; modes: OutputMode[]; models: EvalModels }
  | { kind: 'summarize'; outDir: string; gridFile?: string; allowUnparsed?: boolean }
  | {
      kind: 'replay'
      inDir: string
      outDir: string
      modes: OutputMode[]
      models: Pick<GeminiModels, 'title' | 'suggestions'>
      approveUsd?: number
    }

export interface PromptText {
  mode: OutputMode
  text: string
}

export interface GridEntry {
  id: string
  mode: OutputMode
  run: string
  prompt: string
  message: { content: string; parts: Part[] }
}

function stamp(now: Date): string {
  return now.toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')
}

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

export function parseEvalArgs(argv: string[], enabled: OutputMode[], now: Date): EvalCommand {
  const values = new Map<string, string>()
  const flags = new Set<string>()
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (['--prompt-sizes', '--allow-unparsed', '--full-grid'].includes(arg)) flags.add(arg)
    else if (
      [
        '--modes',
        '--runs',
        '--prompts',
        '--out',
        '--grid',
        '--summarize',
        '--approve-usd',
        '--chat-model',
        '--suggestion-model',
        '--title-model',
        '--replay',
      ].includes(arg)
    ) {
      values.set(arg, argv[++i] ?? '')
    } else throw new Error(`Unknown argument ${arg}`)
  }
  const summarizeDir = values.get('--summarize')
  if (summarizeDir !== undefined) {
    const gridFile = values.get('--grid')
    return {
      kind: 'summarize',
      outDir: summarizeDir,
      ...(gridFile !== undefined && { gridFile }),
      ...(flags.has('--allow-unparsed') && { allowUnparsed: true }),
    }
  }
  const replayDir = values.get('--replay')
  if (replayDir !== undefined) return replayCommand(replayDir, values, flags, now)
  const requested = values.has('--modes') ? list(values.get('--modes')) : enabled
  const unknown = requested.filter((mode) => !enabled.includes(mode as OutputMode))
  if (unknown.length > 0) {
    throw new Error(`Mode ${unknown.join(',')} is not enabled (GENUI_OUTPUT_MODES)`)
  }
  const modes = requested as OutputMode[]
  if (values.has('--title-model')) throw new Error('--title-model applies to --replay only')
  const models = evalModels(values)
  if (flags.has('--prompt-sizes')) return { kind: 'prompt-sizes', modes, models }
  const fullGrid = flags.has('--full-grid')
  if (fullGrid && (values.has('--prompts') || values.has('--runs'))) {
    throw new Error('--full-grid runs all prompts 3 times; drop --prompts and --runs')
  }
  const runs = Number(values.get('--runs') ?? (fullGrid ? FULL_GRID_RUNS : DEFAULT_RUNS))
  if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive integer')
  const promptIds = list(values.get('--prompts'))
  if (!fullGrid && promptIds.length === 0) {
    throw new Error(
      'Pass --prompts P01,P02 for a targeted run, or --full-grid for all prompts × 3 runs'
    )
  }
  const tag = stamp(now)
  return {
    kind: 'run',
    modes,
    runs,
    promptIds,
    outDir: values.get('--out') ?? `eval-out/${tag}`,
    gridFile: values.get('--grid') ?? `../frontend/eval-data/${tag}.json`,
    models,
    ...approval(values),
  }
}

function approval(values: Map<string, string>): { approveUsd?: number } {
  const approved = values.get('--approve-usd')
  return approved === undefined ? {} : { approveUsd: positiveUsd(approved) }
}

function isOutputMode(mode: string): mode is OutputMode {
  return OUTPUT_MODES.some((known) => known === mode)
}

function existingModes(requested: string[]): OutputMode[] {
  const unknown = requested.filter((mode) => !isOutputMode(mode))
  if (unknown.length > 0) throw new Error(`Mode ${unknown.join(',')} does not exist`)
  return requested.filter(isOutputMode)
}

const RUN_SIZE_FLAGS = ['--prompts', '--runs', '--full-grid', '--grid']

function replayCommand(
  inDir: string,
  values: Map<string, string>,
  flags: Set<string>,
  now: Date
): EvalCommand {
  if (values.has('--chat-model')) throw new Error('--chat-model does not apply to --replay')
  const sizeFlag = RUN_SIZE_FLAGS.find((flag) => values.has(flag) || flags.has(flag))
  if (sizeFlag !== undefined) {
    throw new Error(
      `${sizeFlag} does not apply to --replay; it replays every stored turn of --modes`
    )
  }
  const outDir = values.get('--out') ?? `eval-out/replay-${stamp(now)}`
  if (resolve(outDir) === resolve(inDir)) {
    throw new Error(
      '--out is the --replay folder; replay.json there would be read as a turn record. Pick another --out or leave it off'
    )
  }
  return {
    kind: 'replay',
    inDir,
    outDir,
    modes: values.has('--modes') ? existingModes(list(values.get('--modes'))) : [...OUTPUT_MODES],
    models: {
      title: modelFlag(values, '--title-model', DEFAULT_GEMINI_MODELS.title),
      suggestions: modelFlag(values, '--suggestion-model', DEFAULT_GEMINI_MODELS.suggestions),
    },
    ...approval(values),
  }
}

function modelFlag(values: Map<string, string>, flag: string, fallback: string): string {
  const model = values.get(flag)
  if (model === undefined) return fallback
  if (model.trim() === '') throw new Error(`${flag} needs a model ID`)
  if (!hasPrice(model)) {
    throw new Error(
      `${flag} ${model} has no price in MODEL_PRICES (backend/src/eval/cost.ts); add its USD per 1M input and output tokens first`
    )
  }
  return model
}

function evalModels(values: Map<string, string>): EvalModels {
  return {
    chat: modelFlag(values, '--chat-model', DEFAULT_GEMINI_MODELS.chat),
    suggestions: modelFlag(values, '--suggestion-model', DEFAULT_GEMINI_MODELS.suggestions),
  }
}

function positiveUsd(value: string): number {
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('--approve-usd must be a positive amount in USD')
  }
  return amount
}

export function promptTexts(
  modes: OutputMode[],
  components: UiComponent[],
  formats: Partial<Record<Exclude<OutputMode, 'tools'>, OutputFormat>>
): PromptText[] {
  return modes.flatMap((mode): PromptText[] => {
    if (mode === 'tools') {
      return [{ mode, text: JSON.stringify(new RenderSession(components).tools) }]
    }
    const format = formats[mode]
    return format ? [{ mode, text: format.prompt(components) }] : []
  })
}

export function gridEntries(records: EvalRecord[], prompts: ModePrompt[]): GridEntry[] {
  const textOf = new Map(prompts.map((p) => [p.id, p.text]))
  return records.map((r) => ({
    id: r.id,
    mode: r.mode,
    run: r.run,
    prompt: textOf.get(r.id) ?? '',
    message: r.message,
  }))
}

export function unrunnableModes(
  modes: OutputMode[],
  loop: Pick<AIProvider, 'effectiveMode'>
): OutputMode[] {
  return modes.filter((mode) => loop.effectiveMode(mode) !== mode)
}
