import type { AIProvider, StreamItem } from '../providers/AIProvider'
import { PartAssembler } from '../core/parts'
import { partEvents } from '../core/streamParts'
import type { PartFeatures } from '../core/streamParts'
import type { OutputMode } from '../ui/outputMode'
import type { EvalRecord, GenuiTurnLine, TurnTiming } from './summarize'

export interface ModePrompt {
  id: string
  category: string
  text: string
  uiSuited: boolean
}

const ALL_FEATURES: PartFeatures = { activity: true, reasoning: true, sources: true, ui: true }

const UI_PART_COMPONENTS = [
  'table',
  'bar_chart',
  'line_chart',
  'flowchart',
  'state_diagram',
  'sequence_diagram',
  'flashcards',
  'openui',
  'a2ui',
]

export class TurnLineCapture {
  private readonly lines = new Map<OutputMode, GenuiTurnLine>()

  hook(raw: string): void {
    if (!raw.includes('"genui.turn"')) return
    const line = JSON.parse(raw) as GenuiTurnLine
    this.lines.set(line.requestedMode, line)
  }

  take(mode: OutputMode): GenuiTurnLine | null {
    const line = this.lines.get(mode) ?? null
    this.lines.delete(mode)
    return line
  }
}

export async function evalExecutor(name: string): Promise<Record<string, unknown>> {
  if (name === 'get_english_mistakes') return { mistakes: [] }
  if (name.startsWith('get_')) return { error: 'Not available in the mode eval.' }
  return { ok: true }
}

function errorClass(err: unknown): string {
  return err instanceof Error ? err.constructor.name : typeof err
}

export function storedMessage(
  items: StreamItem[],
  error?: string,
  timing?: TurnTiming
): EvalRecord['message'] {
  let clock = 0
  const parts = new PartAssembler(() => clock)
  items.forEach((item, i) => {
    clock = timing?.arrivedAtMs[i] ?? 0
    if (typeof item !== 'string' && item.type === 'suggestions') return
    partEvents(parts, item, ALL_FEATURES, UI_PART_COMPONENTS)
  })
  clock = timing?.endedAtMs ?? 0
  parts.close(error ? 'error' : 'done')
  return { content: parts.content, parts: parts.storedParts }
}

export async function evalTurn(
  loop: AIProvider,
  prompt: ModePrompt,
  mode: OutputMode,
  run: string,
  capture: TurnLineCapture
): Promise<EvalRecord> {
  const items: StreamItem[] = []
  const arrivedAtMs: number[] = []
  const startedAt = Date.now()
  let error: string | undefined
  const decodeErrors: string[] = []
  try {
    for await (const item of loop.chatStream([], prompt.text, evalExecutor, undefined, {
      outputMode: mode,
      requestedMode: mode,
      onDecodeErrors: (errors) => decodeErrors.push(...errors),
    })) {
      items.push(item)
      arrivedAtMs.push(Date.now() - startedAt)
    }
  } catch (err) {
    error = errorClass(err)
  }
  const timing = { arrivedAtMs, endedAtMs: Date.now() - startedAt }
  return {
    id: prompt.id,
    mode,
    run,
    metrics: capture.take(mode),
    items,
    message: storedMessage(items, error, timing),
    timing,
    ...(error && { error }),
    ...(decodeErrors.length > 0 && { decodeErrors }),
  }
}
