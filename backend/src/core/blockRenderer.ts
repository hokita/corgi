import type { RenderComponent, StreamItem } from '../providers/AIProvider'
import type {
  DecodeErrorCode,
  DecodeIssue,
  DecodedItem,
  OutputFormat,
  TextVersion,
} from '../ui/formats/types'
import type { RenderContext, RenderFailure, RenderSession } from './renderTools'
import { uiFallbackText } from './parts'

export const MAX_FALLBACK_SOURCE_CHARS = 2000
export const MAX_HIDDEN_SOURCE_BYTES = 16 * 1024
export const TEXT_VERSION_NOTICE = "Couldn't show this as UI, so here is a text version."

export type BlockFailure = DecodeErrorCode | RenderFailure

export interface HeldBlock {
  source: string
  items: DecodedItem[]
  componentFailures: DecodeIssue[]
  textVersion?: TextVersion
}

export interface BlockResult {
  items: StreamItem[]
  rendered: number
  failures: BlockFailure[]
  details?: DecodeIssue[]
  decodeErrors?: string[]
  overflow: number
  componentFailures: DecodeIssue[]
  held?: HeldBlock
}

export function failureDetails(result: Pick<BlockResult, 'failures' | 'details'>): DecodeIssue[] {
  return result.failures.map((_, i) => result.details?.[i] ?? {})
}

const NOUN: Record<RenderComponent, string> = {
  table: 'a table',
  chart: 'a chart',
  diagram: 'a diagram',
  sequence: 'a sequence diagram',
  flashcards: 'flashcards',
  openui: 'a card',
  a2ui: 'a card',
}

const REFUSAL: Record<RenderComponent, string> = {
  table: 'it had no data',
  chart: 'its numbers did not come from this conversation',
  diagram: 'it had no content',
  sequence: 'it had no content',
  flashcards: 'there was no study material in this conversation',
  openui: 'there was no study material in this conversation',
  a2ui: 'there was no study material in this conversation',
}

function reasonText(
  failure: BlockFailure,
  format: OutputFormat,
  component?: RenderComponent
): string {
  if (failure === 'refused' && component) return REFUSAL[component]
  if (failure === 'over_budget') return 'this message has no room left'
  if (failure === 'too_large') return `the ${format.label} block was too large`
  if (failure === 'unclosed') return `the ${format.label} block was cut off`
  return `the ${format.label} block was invalid`
}

export function fallbackFence(source: string): string {
  const shown =
    source.length > MAX_FALLBACK_SOURCE_CHARS
      ? source.slice(0, MAX_FALLBACK_SOURCE_CHARS) + '…'
      : source
  const longestRun = Math.max(0, ...(shown.match(/`+/g) ?? []).map((run) => run.length))
  const fence = '`'.repeat(Math.max(3, longestRun + 1))
  return `${fence}\n${shown}\n${fence}`
}

export function hiddenSource(source: string): string {
  const encoder = new TextEncoder()
  if (encoder.encode(source).length <= MAX_HIDDEN_SOURCE_BYTES) return source
  let end = Math.min(source.length, MAX_HIDDEN_SOURCE_BYTES)
  while (encoder.encode(source.slice(0, end)).length > MAX_HIDDEN_SOURCE_BYTES) end--
  const last = source.charCodeAt(end - 1)
  return source.slice(0, last >= 0xd800 && last <= 0xdbff ? end - 1 : end)
}

function textOf(version: TextVersion | undefined): string {
  try {
    return version?.() ?? ''
  } catch {
    return ''
  }
}

function fallbackItems(
  source: string,
  format: OutputFormat,
  failure: BlockFailure,
  version: TextVersion | undefined,
  component?: RenderComponent
): StreamItem[] {
  if (format.textVersions) {
    const summary = textOf(version)
    return [
      {
        type: 'notice',
        kind: 'ui_fallback',
        ...(summary && { fallbackText: summary }),
        text: component
          ? `Couldn't show this as ${NOUN[component]} (${reasonText(failure, format, component)}), so here is a text version.`
          : TEXT_VERSION_NOTICE,
        source: hiddenSource(source),
      },
    ]
  }
  const noun = component ? NOUN[component] : 'UI'
  return [
    {
      type: 'notice',
      kind: 'ui_fallback',
      text: `Couldn't show this as ${noun} (${reasonText(failure, format, component)}), so here it is as text.`,
    },
    uiFallbackText(fallbackFence(source)),
  ]
}

export function failedBlock(
  source: string,
  format: OutputFormat,
  failure: 'too_large' | 'unclosed'
): BlockResult {
  return failedResult(source, format, failure, [reasonText(failure, format)], {}, () =>
    format.textVersions ? textOf(format.decode(source).textVersion) : ''
  )
}

function failedResult(
  source: string,
  format: OutputFormat,
  failure: BlockFailure,
  decodeErrors: string[],
  issue: DecodeIssue = {},
  version?: TextVersion
): BlockResult {
  return {
    items: fallbackItems(source, format, failure, version),
    rendered: 0,
    failures: [failure],
    details: [issue],
    decodeErrors,
    overflow: 0,
    componentFailures: [],
  }
}

function acceptItems(
  source: string,
  decoded: DecodedItem[],
  componentFailures: DecodeIssue[],
  version: TextVersion | undefined,
  format: OutputFormat,
  render: RenderSession,
  context: RenderContext,
  holdRefusals: boolean
): BlockResult {
  const items: StreamItem[] = []
  const held: DecodedItem[] = []
  const failures: BlockFailure[] = []
  let rendered = 0
  let overflow = 0
  let firstFailed: RenderComponent | undefined
  for (const item of decoded) {
    const outcome = render.accept(item.component, item.args, context)
    if (outcome.item) {
      items.push(outcome.item)
      rendered++
    } else if (outcome.fallbackText) {
      items.push(uiFallbackText(outcome.fallbackText))
      if (outcome.overflow) overflow++
    } else if (outcome.failure === 'refused' && holdRefusals) {
      held.push(item)
    } else if (outcome.failure) {
      if (failures.length === 0) firstFailed = item.component
      failures.push(outcome.failure)
    }
  }
  return {
    items:
      failures.length > 0
        ? [...items, ...fallbackItems(source, format, failures[0], version, firstFailed)]
        : items,
    rendered,
    failures,
    overflow,
    componentFailures: rendered > 0 ? componentFailures : [],
    ...(held.length > 0 && {
      held: { source, items: held, componentFailures, textVersion: version },
    }),
  }
}

function exceptionClass(err: unknown): string {
  if (err instanceof Error) return err.constructor.name
  return err === null ? 'null' : typeof err
}

function guarded(source: string, format: OutputFormat, work: () => BlockResult): BlockResult {
  try {
    return work()
  } catch (err) {
    console.warn(
      JSON.stringify({
        event: 'genui.block_exception',
        mode: format.mode,
        error: exceptionClass(err),
      })
    )
    return failedResult(source, format, 'syntax', [exceptionClass(err)])
  }
}

export function renderBlock(
  source: string,
  format: OutputFormat,
  render: RenderSession,
  context: RenderContext,
  holdRefusals = false
): BlockResult {
  return guarded(source, format, () => {
    const decoded = format.decode(source)
    if (!decoded.ok) {
      return failedResult(
        source,
        format,
        decoded.code,
        decoded.errors,
        decoded.issues?.[0],
        decoded.textVersion
      )
    }
    if (decoded.items.length === 0) {
      return failedResult(
        source,
        format,
        'empty',
        ['The block has no components.'],
        {},
        decoded.textVersion
      )
    }
    return acceptItems(
      source,
      decoded.items,
      decoded.componentFailures ?? [],
      decoded.textVersion,
      format,
      render,
      context,
      holdRefusals
    )
  })
}

export function renderHeld(
  held: HeldBlock,
  format: OutputFormat,
  render: RenderSession,
  context: RenderContext
): BlockResult {
  return guarded(held.source, format, () =>
    acceptItems(
      held.source,
      held.items,
      held.componentFailures,
      held.textVersion,
      format,
      render,
      context,
      false
    )
  )
}
