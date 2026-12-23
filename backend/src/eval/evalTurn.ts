import type { AIProvider, StreamItem } from '../providers/AIProvider'
import { PartAssembler } from '../core/parts'
import { partEvents } from '../core/streamParts'
import type { PartFeatures } from '../core/streamParts'
import type { OutputMode } from '../ui/outputMode'
import type { EvalRecord, GenuiTurnLine } from './summarize'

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

export async function evalTurn(
  loop: AIProvider,
  prompt: ModePrompt,
  mode: OutputMode,
  run: string,
  capture: TurnLineCapture
): Promise<EvalRecord> {
  const items: StreamItem[] = []
  const parts = new PartAssembler()
  let error: string | undefined
  try {
    for await (const item of loop.chatStream([], prompt.text, evalExecutor, undefined, {
      outputMode: mode,
      requestedMode: mode,
    })) {
      items.push(item)
      if (typeof item !== 'string' && item.type === 'suggestions') continue
      partEvents(parts, item, ALL_FEATURES, UI_PART_COMPONENTS)
    }
  } catch (err) {
    error = errorClass(err)
  }
  parts.close(error ? 'error' : 'done')
  return {
    id: prompt.id,
    mode,
    run,
    metrics: capture.take(mode),
    items,
    message: { content: parts.content, parts: parts.storedParts },
    ...(error && { error }),
  }
}
