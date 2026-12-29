import type { StreamItem, UiItem } from '../providers/AIProvider'
import type { Part } from '../core/parts'
import type { Usage } from '../core/model'
import { OUTPUT_MODES } from '../ui/outputMode'
import type { OutputMode } from '../ui/outputMode'
import { isOpenUIBlockComponent } from '../ui/formats/openuiProgram'
import { a2uiComponentNames } from '../ui/formats/a2ui/surfaceMessages'
import { UnparsedBlockError, answerContent, itemContent } from './contentKinds'
import type { AnswerContent } from './contentKinds'
import type { EvalModels } from './runModels'

export interface GenuiTurnLine {
  event: 'genui.turn'
  mode: OutputMode
  requestedMode: OutputMode
  effectiveMode: OutputMode
  steps: number
  unpricedSteps?: number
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
  partialFailures?: number
  overflow: number
  nearMissFences: number
}

export interface UnknownUiItem {
  type: 'unknown_ui'
  component: string
  props: unknown
}

export type EvalItem = StreamItem | UnknownUiItem

export interface EvalRecord {
  id: string
  mode: OutputMode
  run: string
  models?: EvalModels
  metrics: GenuiTurnLine | null
  items: EvalItem[]
  message: { content: string; parts: Part[] }
  timing?: TurnTiming
  error?: string
  errorStatus?: number
  suggestionErrorStatus?: number
  suggestionUsage?: Usage | null
  decodeErrors?: string[]
}

export interface TurnTiming {
  arrivedAtMs: number[]
  endedAtMs: number
}

interface PromptSummary {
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
  contentTableShare: number
  followUpTurns: number
  chartRepeatsTableTurns: number
  staleArgumentTurns: number
  unparsedUiTurns: number
  unclassifiedComponents: Record<string, number>
  fallbacks: number
  partialFailures: number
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
const TABLE_COMPONENTS: readonly string[] = ['table', 'Table']
const HTTPS_URL = /["(<]https:\/\/[^"\s)>]+/

export interface SummarizeOptions {
  allowUnparsed?: boolean
}

export class UnparsedRecordsError extends Error {
  constructor(readonly records: string[]) {
    super(
      `${records.length} UI answer(s) do not parse, so their components cannot be counted. Fix them, or pass --allow-unparsed to leave them out:\n${records.join('\n')}`
    )
    this.name = 'UnparsedRecordsError'
  }
}

interface Analysis {
  content: AnswerContent
  blockNames: string[]
  allNames: string[]
}

const analyses = new WeakMap<EvalRecord, Analysis>()

function uiItems(record: EvalRecord): (UiItem | UnknownUiItem)[] {
  return record.items.filter(
    (item): item is UiItem | UnknownUiItem =>
      typeof item !== 'string' && (item.type === 'ui' || item.type === 'unknown_ui')
  )
}

function itemNames(item: UiItem | UnknownUiItem): { blockNames: string[]; allNames: string[] } {
  if (item.type === 'unknown_ui')
    return { blockNames: [item.component], allNames: [item.component] }
  if (item.component === 'openui') {
    const allNames = itemContent(item).uses.map((use) => use.name)
    return { blockNames: allNames.filter(isOpenUIBlockComponent), allNames }
  }
  const names =
    item.component === 'a2ui' ? a2uiComponentNames(item.props.messages) : [item.component]
  return { blockNames: names, allNames: names }
}

function analyze(record: EvalRecord): Analysis {
  const names = uiItems(record).map(itemNames)
  return {
    content: answerContent(record.items),
    blockNames: names.flatMap((n) => n.blockNames),
    allNames: names.flatMap((n) => n.allNames),
  }
}

function analysisOf(record: EvalRecord): Analysis {
  const analysis = analyses.get(record)
  if (!analysis) throw new Error(`${recordName(record)} was not analyzed`)
  return analysis
}

function recordName(record: EvalRecord): string {
  return `${record.id}.${record.mode}.${record.run}`
}

function componentsOf(record: EvalRecord): string[] {
  return analysisOf(record).blockNames
}

function contentOf(record: EvalRecord): AnswerContent {
  return analysisOf(record).content
}

function tableShare(kinds: string[]): number {
  return kinds.length > 0 ? kinds.filter((kind) => kind === 'table').length / kinds.length : 0
}

function medianKinds(records: EvalRecord[]): number | null {
  return median(records.filter((r) => uiItems(r).length > 0).map((r) => contentOf(r).kinds.length))
}

function hasInput(record: EvalRecord): boolean {
  return analysisOf(record).allNames.some((component) => INPUT_COMPONENTS.includes(component))
}

function hasLink(record: EvalRecord): boolean {
  return uiItems(record).some((item) => HTTPS_URL.test(JSON.stringify(item.props)))
}

function isInteractive(record: EvalRecord): boolean {
  const { kinds } = contentOf(record)
  return kinds.includes('flashcards') || kinds.includes('form')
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

function modeSummary(mode: OutputMode, records: EvalRecord[], unparsed: number): ModeSummary {
  const ok = succeeded(records)
  const lines = ok.flatMap((r) => (r.metrics ? [r.metrics] : []))
  const components = ok.flatMap(componentsOf)
  const content = ok.map(contentOf)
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
    medianContentKinds: medianKinds(ok),
    contentTableShare: tableShare(content.flatMap((c) => c.instances)),
    followUpTurns: content.filter((c) => c.followUps).length,
    chartRepeatsTableTurns: content.filter((c) => c.chartRepeatsTable).length,
    staleArgumentTurns: content.filter((c) => c.staleArguments).length,
    unparsedUiTurns: unparsed,
    unclassifiedComponents: countCodes(content.flatMap((c) => c.unclassified)),
    fallbacks,
    partialFailures: sum(lines.map((l) => l.partialFailures ?? 0)),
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

export function summarize(records: EvalRecord[], options: SummarizeOptions = {}): ModeSummary[] {
  const parsed: EvalRecord[] = []
  const unparsed: EvalRecord[] = []
  const reasons: string[] = []
  for (const record of records) {
    try {
      analyses.set(record, analyze(record))
      parsed.push(record)
    } catch (err) {
      if (!(err instanceof UnparsedBlockError)) throw err
      unparsed.push(record)
      reasons.push(`${recordName(record)}: ${err.message}`)
    }
  }
  if (unparsed.length > 0 && !options.allowUnparsed) throw new UnparsedRecordsError(reasons)
  return OUTPUT_MODES.flatMap((mode) => {
    const ofMode = parsed.filter((r) => ranAs(r) === mode)
    const unparsedOfMode = unparsed.filter((r) => ranAs(r) === mode).length
    return ofMode.length > 0 || unparsedOfMode > 0
      ? [modeSummary(mode, ofMode, unparsedOfMode)]
      : []
  })
}
