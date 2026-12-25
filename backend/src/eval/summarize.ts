import type { StreamItem, UiItem } from '../providers/AIProvider'
import type { Part } from '../core/parts'
import { OUTPUT_MODES } from '../ui/outputMode'
import type { OutputMode } from '../ui/outputMode'
import { openUIBlockNames, openUIComponentNames } from '../ui/formats/openuiProgram'
import { a2uiComponentNames } from '../ui/formats/a2ui/surfaceMessages'

export interface GenuiTurnLine {
  event: 'genui.turn'
  mode: OutputMode
  requestedMode: OutputMode
  effectiveMode: OutputMode
  steps: number
  inputTokens: number
  outputTokens: number
  reasoningTokens: number
  firstTextMs: number | null
  firstUiMs: number | null
  totalMs: number
  toolRenderCalls: number
  toolInvalidCalls: number
  blocks: number
  rendered: number
  fallbacks: number
  failureCodes: string[]
  overflow: number
  nearMissFences: number
}

export interface EvalRecord {
  id: string
  mode: OutputMode
  run: string
  metrics: GenuiTurnLine | null
  items: StreamItem[]
  message: { content: string; parts: Part[] }
  timing?: TurnTiming
  error?: string
  decodeErrors?: string[]
}

export interface TurnTiming {
  arrivedAtMs: number[]
  endedAtMs: number
}

export interface PromptSummary {
  turns: number
  errors: number
  uiTurns: number
  linkTurns: number
  interactiveTurns: number
  inputTurns: number
  kinds: string[]
}

export interface ModeSummary extends Omit<PromptSummary, 'kinds'> {
  mode: OutputMode
  componentsPerTurn: number
  distinctKinds: string[]
  tableShare: number
  medianContentKinds: number | null
  medianContentKindsWithFollowUps: number | null
  contentTableShare: number
  contentTableShareWithFollowUps: number
  fallbacks: number
  blocks: number
  fallbackRate: number
  failureCodes: Record<string, number>
  invalidCalls: number
  mismatchedTurns: number
  overflow: number
  nearMissFences: number
  medianSteps: number | null
  medianInputTokens: number | null
  medianInputTokensPerStep: number | null
  medianOutputTokens: number | null
  medianFirstUiMs: number | null
  medianTotalMs: number | null
  missingMetrics: number
  byPrompt: Record<string, PromptSummary>
}

const INTERACTIVE_COMPONENTS: readonly string[] = [
  'flashcards',
  'Flashcards',
  'Form',
  'Buttons',
  'FollowUpBlock',
  'Button',
  'TextField',
  'CheckBox',
  'ChoicePicker',
  'Slider',
  'DateTimeInput',
]
const INPUT_COMPONENTS: readonly string[] = [
  'TextField',
  'CheckBox',
  'ChoicePicker',
  'Slider',
  'DateTimeInput',
  'Input',
  'TextArea',
  'Select',
  'RadioGroup',
  'CheckBoxGroup',
]
const LAYOUT_COMPONENTS: readonly string[] = [
  'Row',
  'Column',
  'List',
  'Card',
  'Divider',
  'Text',
  'Icon',
  'CardHeader',
  'TextContent',
  'MarkDownRenderer',
  'Separator',
]
const NAVIGATION_COMPONENTS: readonly string[] = ['FollowUpBlock']
const TABLE_COMPONENTS: readonly string[] = ['table', 'Table']
const HTTPS_URL = /["(<]https:\/\/[^"\s)>]+/

function uiItems(record: EvalRecord): UiItem[] {
  return record.items.filter(
    (item): item is UiItem => typeof item !== 'string' && item.type === 'ui'
  )
}

function componentsOf(record: EvalRecord): string[] {
  return uiItems(record).flatMap((item) => {
    if (item.component === 'openui') return openUIBlockNames(item.props.source)
    if (item.component === 'a2ui') return a2uiComponentNames(item.props.messages)
    return [item.component]
  })
}

function contentWithFollowUpsOf(record: EvalRecord): string[] {
  return componentsOf(record).filter((component) => !LAYOUT_COMPONENTS.includes(component))
}

function contentOf(record: EvalRecord): string[] {
  return contentWithFollowUpsOf(record).filter(
    (component) => !NAVIGATION_COMPONENTS.includes(component)
  )
}

function tableShare(components: string[]): number {
  return components.length > 0
    ? components.filter((c) => TABLE_COMPONENTS.includes(c)).length / components.length
    : 0
}

function medianKinds(records: EvalRecord[], of: (record: EvalRecord) => string[]): number | null {
  return median(records.filter((r) => uiItems(r).length > 0).map((r) => new Set(of(r)).size))
}

function allNamesOf(record: EvalRecord): string[] {
  return uiItems(record).flatMap((item) =>
    item.component === 'openui' ? openUIComponentNames(item.props.source) : componentsOf(record)
  )
}

function hasInput(record: EvalRecord): boolean {
  return allNamesOf(record).some((component) => INPUT_COMPONENTS.includes(component))
}

function hasLink(record: EvalRecord): boolean {
  return uiItems(record).some((item) => HTTPS_URL.test(JSON.stringify(item.props)))
}

function isInteractive(record: EvalRecord): boolean {
  return componentsOf(record).some((component) => INTERACTIVE_COMPONENTS.includes(component))
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0)
}

function kindsOf(records: EvalRecord[]): string[] {
  return [...new Set(records.flatMap(componentsOf))].sort()
}

function succeeded(records: EvalRecord[]): EvalRecord[] {
  return records.filter((r) => r.error === undefined)
}

function promptSummary(records: EvalRecord[]): PromptSummary {
  const ok = succeeded(records)
  return {
    turns: ok.length,
    errors: records.length - ok.length,
    uiTurns: ok.filter((r) => uiItems(r).length > 0).length,
    linkTurns: ok.filter(hasLink).length,
    interactiveTurns: ok.filter(isInteractive).length,
    inputTurns: ok.filter(hasInput).length,
    kinds: kindsOf(ok),
  }
}

function countCodes(codes: string[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const code of codes) counts[code] = (counts[code] ?? 0) + 1
  return counts
}

function modeSummary(mode: OutputMode, records: EvalRecord[]): ModeSummary {
  const ok = succeeded(records)
  const lines = ok.flatMap((r) => (r.metrics ? [r.metrics] : []))
  const components = ok.flatMap(componentsOf)
  const content = ok.flatMap(contentOf)
  const blocks = sum(lines.map((l) => l.blocks))
  const fallbacks = sum(lines.map((l) => l.fallbacks))
  const ids = [...new Set(records.map((r) => r.id))].sort()
  const { kinds, ...overall } = promptSummary(records)
  return {
    mode,
    ...overall,
    componentsPerTurn: ok.length > 0 ? components.length / ok.length : 0,
    distinctKinds: kinds,
    tableShare:
      components.length > 0
        ? components.filter((c) => TABLE_COMPONENTS.includes(c)).length / components.length
        : 0,
    medianContentKinds: medianKinds(ok, contentOf),
    medianContentKindsWithFollowUps: medianKinds(ok, contentWithFollowUpsOf),
    contentTableShare: tableShare(content),
    contentTableShareWithFollowUps: tableShare(ok.flatMap(contentWithFollowUpsOf)),
    fallbacks,
    blocks,
    fallbackRate: blocks > 0 ? fallbacks / blocks : 0,
    failureCodes: countCodes(lines.flatMap((l) => l.failureCodes)),
    invalidCalls: sum(lines.map((l) => l.toolInvalidCalls)),
    mismatchedTurns: lines.filter((l) => l.requestedMode !== l.effectiveMode).length,
    overflow: sum(lines.map((l) => l.overflow)),
    nearMissFences: sum(lines.map((l) => l.nearMissFences)),
    medianSteps: median(lines.map((l) => l.steps)),
    medianInputTokens: median(lines.map((l) => l.inputTokens)),
    medianInputTokensPerStep: median(
      lines.filter((l) => l.steps > 0).map((l) => l.inputTokens / l.steps)
    ),
    medianOutputTokens: median(lines.map((l) => l.outputTokens)),
    medianFirstUiMs: median(lines.flatMap((l) => (l.firstUiMs === null ? [] : [l.firstUiMs]))),
    medianTotalMs: median(lines.map((l) => l.totalMs)),
    missingMetrics: ok.length - lines.length,
    byPrompt: Object.fromEntries(
      ids.map((id) => [id, promptSummary(records.filter((r) => r.id === id))])
    ),
  }
}

function ranAs(record: EvalRecord): OutputMode {
  return record.metrics?.effectiveMode ?? record.mode
}

export function summarize(records: EvalRecord[]): ModeSummary[] {
  return OUTPUT_MODES.flatMap((mode) => {
    const ofMode = records.filter((r) => ranAs(r) === mode)
    return ofMode.length > 0 ? [modeSummary(mode, ofMode)] : []
  })
}
