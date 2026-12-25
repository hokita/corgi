import type { AIProvider, UiComponent } from '../providers/AIProvider'
import { RenderSession } from '../core/renderTools'
import type { Part } from '../core/parts'
import type { OutputFormat } from '../ui/formats/types'
import type { OutputMode } from '../ui/outputMode'
import type { ModePrompt } from './evalTurn'
import type { EvalRecord } from './summarize'

export const DEFAULT_RUNS = 3

export type EvalCommand =
  | {
      kind: 'run'
      modes: OutputMode[]
      runs: number
      promptIds: string[]
      outDir: string
      gridFile: string
    }
  | { kind: 'prompt-sizes'; modes: OutputMode[] }
  | { kind: 'summarize'; outDir: string; gridFile?: string; allowUnparsed?: boolean }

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
    if (arg === '--prompt-sizes' || arg === '--allow-unparsed') flags.add(arg)
    else if (['--modes', '--runs', '--prompts', '--out', '--grid', '--summarize'].includes(arg)) {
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
  const requested = values.has('--modes') ? list(values.get('--modes')) : enabled
  const unknown = requested.filter((mode) => !enabled.includes(mode as OutputMode))
  if (unknown.length > 0) {
    throw new Error(`Mode ${unknown.join(',')} is not enabled (GENUI_OUTPUT_MODES)`)
  }
  const modes = requested as OutputMode[]
  if (flags.has('--prompt-sizes')) return { kind: 'prompt-sizes', modes }
  const runs = Number(values.get('--runs') ?? DEFAULT_RUNS)
  if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive integer')
  const tag = stamp(now)
  return {
    kind: 'run',
    modes,
    runs,
    promptIds: list(values.get('--prompts')),
    outDir: values.get('--out') ?? `eval-out/${tag}`,
    gridFile: values.get('--grid') ?? `../frontend/eval-data/${tag}.json`,
  }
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
