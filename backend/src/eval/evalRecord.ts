import { z } from 'zod'
import type { NoticeKind } from '../core/notices'
import type { StreamItem, UiItem } from '../providers/AIProvider'
import type { OutputMode } from '../ui/outputMode'
import {
  chartProps,
  diagramProps,
  flashcardsProps,
  sequenceProps,
  tableProps,
} from '../ui/shared/catalog'
import { storedMessage } from './evalTurn'
import type { EvalRecord, GenuiTurnLine, UnknownUiItem } from './summarize'

const outputMode = z.enum(['tools', 'openui', 'a2ui']) satisfies z.ZodType<OutputMode>

const genuiTurnLine = z.object({
  event: z.literal('genui.turn'),
  mode: outputMode,
  requestedMode: outputMode,
  effectiveMode: outputMode,
  steps: z.number(),
  unpricedSteps: z.number().optional(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  reasoningTokens: z.number(),
  firstTextMs: z.number().nullable(),
  firstUiMs: z.number().nullable(),
  totalMs: z.number(),
  toolRenderCalls: z.number(),
  toolInvalidCalls: z.number(),
  blocks: z.number(),
  rendered: z.number(),
  fallbacks: z.number(),
  failureCodes: z.array(z.string()),
  partialFailures: z.number().optional(),
  overflow: z.number(),
  nearMissFences: z.number(),
}) satisfies z.ZodType<GenuiTurnLine>

const uiBase = { type: z.literal('ui'), version: z.number(), fallbackText: z.string() }

const uiItem = z.union([
  z.object({ ...uiBase, component: z.literal('table'), props: tableProps }),
  z.object({ ...uiBase, component: z.enum(['bar_chart', 'line_chart']), props: chartProps }),
  z.object({ ...uiBase, component: z.enum(['flowchart', 'state_diagram']), props: diagramProps }),
  z.object({ ...uiBase, component: z.literal('sequence_diagram'), props: sequenceProps }),
  z.object({ ...uiBase, component: z.literal('flashcards'), props: flashcardsProps }),
  z.object({ ...uiBase, component: z.literal('openui'), props: z.object({ source: z.string() }) }),
  z.object({
    ...uiBase,
    component: z.literal('a2ui'),
    props: z.object({ messages: z.array(z.unknown()) }),
  }),
]) satisfies z.ZodType<UiItem>

const KNOWN_COMPONENTS: Record<UiItem['component'], true> = {
  table: true,
  bar_chart: true,
  line_chart: true,
  flowchart: true,
  state_diagram: true,
  sequence_diagram: true,
  flashcards: true,
  openui: true,
  a2ui: true,
}

const KNOWN_COMPONENT_NAMES: ReadonlySet<string> = new Set(Object.keys(KNOWN_COMPONENTS))

function isKnownComponent(component: string): boolean {
  return KNOWN_COMPONENT_NAMES.has(component)
}

const unknownUiItem = z
  .object({ type: z.literal('ui'), component: z.string(), props: z.unknown() })
  .refine((item) => !isKnownComponent(item.component))
  .transform(
    (item): UnknownUiItem => ({ type: 'unknown_ui', component: item.component, props: item.props })
  )

const noticeKind = z.enum([
  'truncated',
  'repetition',
  'step_limit',
  'deadline',
  'ui_fallback',
]) satisfies z.ZodType<NoticeKind>

const streamItem = z.union([
  z.string(),
  z.object({ type: z.literal('suggestions'), items: z.array(z.string()) }),
  z.object({
    type: z.literal('notice'),
    kind: noticeKind,
    text: z.string(),
    source: z.string().optional(),
    fallbackText: z.string().optional(),
  }),
  z.object({ type: z.literal('reasoning'), text: z.string() }),
  z.object({
    type: z.literal('sources'),
    queries: z.array(z.string()).optional(),
    sources: z.array(
      z.object({ title: z.string(), url: z.string(), domain: z.string().optional() })
    ),
    attribution: z.object({ provider: z.string(), html: z.string() }).optional(),
  }),
  z.object({
    type: z.literal('activity'),
    phase: z.literal('start'),
    id: z.string(),
    tool: z.string(),
    label: z.string(),
  }),
  z.object({
    type: z.literal('activity'),
    phase: z.literal('end'),
    id: z.string(),
    tool: z.string(),
    label: z.string(),
    status: z.enum(['done', 'error']),
    durationMs: z.number(),
  }),
  uiItem,
]) satisfies z.ZodType<StreamItem>

const usage = z.object({
  input: z.number().optional(),
  output: z.number().optional(),
  reasoning: z.number().optional(),
  total: z.number().optional(),
})

const storedRecord = z.object({
  id: z.string(),
  mode: outputMode,
  run: z.string(),
  models: z.object({ chat: z.string(), suggestions: z.string() }).optional(),
  metrics: genuiTurnLine.nullable(),
  items: z.array(z.union([streamItem, unknownUiItem])),
  message: z.object({ content: z.string() }),
  timing: z.object({ arrivedAtMs: z.array(z.number()), endedAtMs: z.number() }).optional(),
  error: z.string().optional(),
  errorStatus: z.number().optional(),
  suggestionErrorStatus: z.number().optional(),
  suggestionUsage: usage.nullable().optional(),
  decodeErrors: z.array(z.string()).optional(),
})

export function parseEvalRecord(value: unknown, source: string): EvalRecord {
  const parsed = storedRecord.safeParse(value)
  if (!parsed.success) throw new Error(`${source} is not an eval record: ${parsed.error.message}`)
  const record = parsed.data
  const { parts } = storedMessage(record.items, record.error, record.timing)
  return { ...record, message: { content: record.message.content, parts } }
}
