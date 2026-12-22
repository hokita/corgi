import type { StreamItem, UiComponent } from '../providers/AIProvider'
import type { DecodeErrorCode, DecodedItem, OutputFormat } from '../ui/formats/types'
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
  failure?: BlockFailure
  held?: HeldBlock
}

const NOUN: Record<UiComponent, string> = {
  table: 'a table',
  chart: 'a chart',
  diagram: 'a diagram',
  sequence: 'a sequence diagram',
  flashcards: 'flashcards',
}

const REFUSAL: Record<UiComponent, string> = {
  table: 'it had no data',
  chart: 'its numbers did not come from this conversation',
  diagram: 'it had no content',
  sequence: 'it had no content',
  flashcards: 'there was no study material in this conversation',
}

function reasonText(failure: BlockFailure, format: OutputFormat, component?: UiComponent): string {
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
  component?: UiComponent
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
  return { items: fallbackItems(source, format, failure), rendered: 0, failure }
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
  let rendered = 0
  let failed: { failure: BlockFailure; component: UiComponent } | undefined
  for (const item of decoded) {
    const outcome = render.accept(item.component, item.args, context)
    if (outcome.item) {
      items.push(outcome.item)
      rendered++
    } else if (outcome.fallbackText) {
      items.push(uiFallbackText(outcome.fallbackText))
    } else if (outcome.failure === 'refused' && holdRefusals) {
      held.push(item)
    } else if (outcome.failure && !failed) {
      failed = { failure: outcome.failure, component: item.component }
    }
  }
  return {
    items: failed
      ? [...items, ...fallbackItems(source, format, failed.failure, failed.component)]
      : items,
    rendered,
    ...(failed && { failure: failed.failure }),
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
    return { items: fallbackItems(source, format, 'syntax'), rendered: 0, failure: 'syntax' }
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
      return {
        items: fallbackItems(source, format, decoded.code),
        rendered: 0,
        failure: decoded.code,
      }
    }
    if (decoded.items.length === 0) {
      return { items: fallbackItems(source, format, 'empty'), rendered: 0, failure: 'empty' }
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
