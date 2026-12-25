import type { ActivityEnd, ActivityStart, UiItem } from '../providers/AIProvider'
import {
  validateChart,
  validateDiagram,
  validateFlashcards,
  validateSequence,
  validateTable,
} from '../ui/catalog'
import type { Attribution, Citation } from './model'
import type { NoticeKind } from './notices'
import type { OutputMode } from '../ui/outputMode'
import { MAX_DEGRADED_TEXT_BYTES, MAX_HIDDEN_SOURCE_MESSAGE_BYTES } from './limits'

export const MAX_REASONING_SUMMARY = 8000

export function uiFallbackText(fallbackText: string): string {
  return `\n\n${fallbackText}\n\n`
}

export interface TextPart {
  id: string
  index: number
  type: 'text'
  text: string
}

export interface ActivityPart {
  id: string
  index: number
  type: 'activity'
  tool: string
  label: string
  status: 'running' | 'done' | 'error'
  durationMs?: number
}

export interface NoticePart {
  id: string
  index: number
  type: 'notice'
  kind: NoticeKind
  text: string
  source?: string
  fallbackText?: string
}

export interface ReasoningPart {
  id: string
  index: number
  type: 'reasoning'
  summary: string
  durationMs?: number
}

export interface SourcesPart {
  id: string
  index: number
  type: 'sources'
  queries?: string[]
  sources: Citation[]
  attribution?: Attribution
}

export interface UiPart {
  id: string
  index: number
  type: 'ui'
  component: string
  version: number
  props: unknown
  fallbackText: string
}

export type Part = TextPart | ActivityPart | NoticePart | ReasoningPart | SourcesPart | UiPart

function uiSummary(part: UiPart): string | undefined {
  if (part.component === 'openui') return 'OpenUI card'
  if (part.component === 'a2ui') return 'A2UI card'
  if (part.component === 'table') {
    const table = validateTable(part.props)
    if (!table.ok) return undefined
    const { title, columns, rows } = table.props
    const name = title ? `table "${title}"` : 'table'
    const labels = columns.map((column) => column.label).join(', ')
    return `${name}: columns ${labels}; ${rows.length} rows`
  }
  if (part.component === 'bar_chart' || part.component === 'line_chart') {
    const chart = validateChart(part.props)
    if (!chart.ok) return undefined
    const { kind, title, x, series } = chart.props
    const labels = series.map((s) => s.label).join(', ')
    return `${kind} chart "${title}": x ${x.label}; series ${labels}; ${x.values.length} points`
  }
  if (part.component === 'flowchart' || part.component === 'state_diagram') {
    const diagram = validateDiagram(part.props)
    if (!diagram.ok) return undefined
    const { title, nodes, edges } = diagram.props
    const kind = part.component === 'flowchart' ? 'flowchart' : 'state diagram'
    return `${kind} "${title}": ${nodes.length} nodes, ${edges.length} edges`
  }
  if (part.component === 'sequence_diagram') {
    const sequence = validateSequence(part.props)
    if (!sequence.ok) return undefined
    const { title, participants, messages } = sequence.props
    return `sequence diagram "${title}": ${participants.length} participants, ${messages.length} messages`
  }
  if (part.component === 'flashcards') {
    const deck = validateFlashcards(part.props)
    if (!deck.ok) return undefined
    return `flashcards "${deck.props.title}": ${deck.props.cards.length} cards`
  }
  return undefined
}

function uiStandIn(part: UiPart): string {
  const summary = uiSummary(part)
  if (!summary) return uiFallbackText(part.fallbackText)
  return `\n\n[${summary}]\n${part.fallbackText}\n\n`
}

export interface AssistantMessageData {
  content: string
  parts: Part[]
  status: MessageStatus
  suggestions?: string[]
  outputMode?: OutputMode
}

const UI_NOT_SAVED = '⚠️ A table here was too large to save.'
const SHORTENED = '\n\n⚠️ This answer was too large to save in full.'

function capUtf8(text: string, maxBytes: number): string {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text
  const room = maxBytes - Buffer.byteLength(SHORTENED, 'utf8')
  let kept = ''
  let used = 0
  for (const char of text) {
    const size = Buffer.byteLength(char, 'utf8')
    if (used + size > room) break
    kept += char
    used += size
  }
  return kept + SHORTENED
}

export function degradedForStorage(message: AssistantMessageData): AssistantMessageData {
  const flat = message.parts
    .map((part) => {
      if (part.type === 'text') return part.text
      if (part.type === 'ui') return uiFallbackText(UI_NOT_SAVED)
      if (part.type === 'notice' && part.fallbackText) return uiFallbackText(part.fallbackText)
      return ''
    })
    .join('')
  const text = capUtf8(flat, MAX_DEGRADED_TEXT_BYTES)
  return {
    content: text,
    parts: [{ id: 'p0', index: 0, type: 'text', text }],
    status: message.status,
    ...(message.suggestions && { suggestions: message.suggestions }),
    ...(message.outputMode && { outputMode: message.outputMode }),
  }
}

export function withUiFallbacks(parts: Part[], components: string[]): Part[] {
  return parts.map((part) => {
    if (part.type !== 'ui' || components.includes(part.component)) return part
    const text: TextPart = { id: part.id, index: part.index, type: 'text', text: part.fallbackText }
    return text
  })
}

export function historyText(parts: Part[]): string {
  return parts
    .map((part) => {
      if (part.type === 'text') return part.text
      if (part.type === 'ui') return uiStandIn(part)
      if (part.type === 'notice' && part.fallbackText) return uiFallbackText(part.fallbackText)
      return ''
    })
    .join('')
}

export interface SourcesInput {
  queries?: string[]
  sources: Citation[]
  attribution?: Attribution
}

interface OpenReasoning {
  part: ReasoningPart
  startedAt: number
  truncated: boolean
}

export type MessageStatus = 'complete' | 'interrupted' | 'error'

export type EndReason =
  | 'max_tokens'
  | 'step_limit'
  | 'deadline'
  | 'cancelled'
  | 'content_filter'
  | 'error'

export type PartEvent =
  | { type: 'part.start'; index: number; part: Part }
  | { type: 'part.delta'; index: number; delta: { text: string } }
  | { type: 'part.end'; index: number; part: Part }

export interface NoticeExtra {
  source?: string
  fallbackText?: string
}

export class PartAssembler {
  private readonly assembled: Part[] = []
  private openText: TextPart | undefined
  private openReasoning: OpenReasoning | undefined
  private readonly runningActivities = new Map<string, ActivityPart>()
  private hiddenSourceBytes = 0

  constructor(private readonly now: () => number = Date.now) {}

  reasoning(delta: string): PartEvent[] {
    if (!delta) return []
    const events: PartEvent[] = []
    if (!this.openReasoning) {
      events.push(...this.closeText())
      const part: ReasoningPart = { ...this.slot(), type: 'reasoning', summary: '' }
      this.assembled.push(part)
      this.openReasoning = { part, startedAt: this.now(), truncated: false }
      events.push({ type: 'part.start', index: part.index, part: { ...part } })
    }
    const open = this.openReasoning
    const room = MAX_REASONING_SUMMARY - open.part.summary.length
    if (room <= 0) {
      open.truncated = true
      return events
    }
    const accepted = delta.slice(0, room)
    if (accepted.length < delta.length) open.truncated = true
    open.part.summary += accepted
    events.push({ type: 'part.delta', index: open.part.index, delta: { text: accepted } })
    return events
  }

  sources(input: SourcesInput): PartEvent[] {
    const events = this.closeOpen()
    const part: SourcesPart = {
      ...this.slot(),
      type: 'sources',
      ...(input.queries && { queries: input.queries }),
      sources: input.sources,
      ...(input.attribution && { attribution: input.attribution }),
    }
    this.assembled.push(part)
    events.push({ type: 'part.start', index: part.index, part: { ...part } })
    events.push({ type: 'part.end', index: part.index, part: { ...part } })
    return events
  }

  text(delta: string): PartEvent[] {
    if (!delta) return []
    const events: PartEvent[] = this.closeReasoning()
    if (!this.openText) {
      this.openText = { ...this.slot(), type: 'text', text: '' }
      this.assembled.push(this.openText)
      events.push({ type: 'part.start', index: this.openText.index, part: { ...this.openText } })
    }
    this.openText.text += delta
    events.push({ type: 'part.delta', index: this.openText.index, delta: { text: delta } })
    return events
  }

  activity(item: ActivityStart | ActivityEnd): PartEvent[] {
    if (item.phase === 'start') {
      const events = this.closeOpen()
      const part: ActivityPart = {
        ...this.slot(),
        type: 'activity',
        tool: item.tool,
        label: item.label,
        status: 'running',
      }
      this.assembled.push(part)
      this.runningActivities.set(item.id, part)
      events.push({ type: 'part.start', index: part.index, part: { ...part } })
      return events
    }
    const part = this.runningActivities.get(item.id)
    if (!part) return []
    this.runningActivities.delete(item.id)
    part.label = item.label
    part.status = item.status
    part.durationMs = item.durationMs
    return [{ type: 'part.end', index: part.index, part: { ...part } }]
  }

  ui(item: UiItem): PartEvent[] {
    const events = this.closeOpen()
    const part: UiPart = {
      ...this.slot(),
      type: 'ui',
      component: item.component,
      version: item.version,
      props: item.props,
      fallbackText: item.fallbackText,
    }
    this.assembled.push(part)
    events.push({ type: 'part.start', index: part.index, part: { ...part } })
    events.push({ type: 'part.end', index: part.index, part: { ...part } })
    return events
  }

  private keepSource(source: string): string | undefined {
    const bytes = Buffer.byteLength(source)
    if (this.hiddenSourceBytes + bytes > MAX_HIDDEN_SOURCE_MESSAGE_BYTES) return undefined
    this.hiddenSourceBytes += bytes
    return source
  }

  notice(kind: NoticeKind, text: string, extra: NoticeExtra = {}): PartEvent[] {
    const events = this.closeOpen()
    const kept = extra.source === undefined ? undefined : this.keepSource(extra.source)
    const part: NoticePart = {
      ...this.slot(),
      type: 'notice',
      kind,
      text,
      ...(kept !== undefined && { source: kept }),
      ...(extra.fallbackText && { fallbackText: extra.fallbackText }),
    }
    this.assembled.push(part)
    events.push({ type: 'part.start', index: part.index, part: { ...part } })
    events.push({ type: 'part.end', index: part.index, part: { ...part } })
    return events
  }

  close(unfinishedActivity: 'done' | 'error' = 'done'): PartEvent[] {
    const events = this.closeOpen()
    for (const part of this.runningActivities.values()) {
      part.status = unfinishedActivity
      events.push({ type: 'part.end', index: part.index, part: { ...part } })
    }
    this.runningActivities.clear()
    return events
  }

  get parts(): Part[] {
    return this.assembled.map((p) => ({ ...p }))
  }

  get storedParts(): Part[] {
    return this.parts.map((p) => {
      if (p.type !== 'sources') return p
      const stored: SourcesPart = {
        id: p.id,
        index: p.index,
        type: 'sources',
        ...(p.queries && { queries: p.queries }),
        sources: p.sources,
      }
      return stored
    })
  }

  get content(): string {
    return this.assembled
      .map((p) => {
        if (p.type === 'text') return p.text
        if (p.type === 'ui') return uiFallbackText(p.fallbackText)
        if (p.type === 'notice' && p.fallbackText) return uiFallbackText(p.fallbackText)
        return ''
      })
      .join('')
  }

  private closeOpen(): PartEvent[] {
    return [...this.closeReasoning(), ...this.closeText()]
  }

  private closeReasoning(): PartEvent[] {
    const open = this.openReasoning
    if (!open) return []
    this.openReasoning = undefined
    if (open.truncated) open.part.summary += '…'
    open.part.durationMs = this.now() - open.startedAt
    return [{ type: 'part.end', index: open.part.index, part: { ...open.part } }]
  }

  private closeText(): PartEvent[] {
    if (!this.openText) return []
    const part = { ...this.openText }
    this.openText = undefined
    return [{ type: 'part.end', index: part.index, part }]
  }

  private slot(): { id: string; index: number } {
    const index = this.assembled.length
    return { id: `p${index}`, index }
  }
}
