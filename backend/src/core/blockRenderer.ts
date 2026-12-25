import type { RenderComponent, StreamItem } from '../providers/AIProvider'
import type { DecodeErrorCode, DecodeIssue, DecodedItem, OutputFormat } from '../ui/formats/types'
import type { RenderContext, RenderFailure, RenderSession } from './renderTools'
import { uiFallbackText } from './parts'

export const MAX_FALLBACK_SOURCE_CHARS = 2000

export type BlockFailure = DecodeErrorCode | RenderFailure

export interface HeldBlock {
  source: string
  items: DecodedItem[]
}

export interface BlockResult {
  items: StreamItem[]
  rendered: number
  failures: BlockFailure[]
  details?: DecodeIssue[]
  decodeErrors?: string[]
  overflow: number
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

function fallbackItems(
  source: string,
  format: OutputFormat,
  failure: BlockFailure,
  component?: RenderComponent
): StreamItem[] {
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
  return failedResult(source, format, failure, [reasonText(failure, format)])
}

function failedResult(
  source: string,
  format: OutputFormat,
  failure: BlockFailure,
  decodeErrors: string[],
  issue: DecodeIssue = {}
): BlockResult {
  return {
    items: fallbackItems(source, format, failure),
    rendered: 0,
    failures: [failure],
    details: [issue],
    decodeErrors,
    overflow: 0,
  }
}

function acceptItems(
  source: string,
  decoded: DecodedItem[],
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
        ? [...items, ...fallbackItems(source, format, failures[0], firstFailed)]
        : items,
    rendered,
    failures,
    overflow,
    ...(held.length > 0 && { held: { source, items: held } }),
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
      return failedResult(source, format, decoded.code, decoded.errors, decoded.issues?.[0])
    }
    if (decoded.items.length === 0) {
      return failedResult(source, format, 'empty', ['The block has no components.'])
    }
    return acceptItems(source, decoded.items, format, render, context, holdRefusals)
  })
}

export function renderHeld(
  held: HeldBlock,
  format: OutputFormat,
  render: RenderSession,
  context: RenderContext
): BlockResult {
  return guarded(held.source, format, () =>
    acceptItems(held.source, held.items, format, render, context, false)
  )
}
