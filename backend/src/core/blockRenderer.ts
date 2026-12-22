import type { StreamItem, UiComponent } from '../providers/AIProvider'
import type { DecodeErrorCode, OutputFormat } from '../ui/formats/types'
import type { RenderContext, RenderFailure, RenderSession } from './renderTools'
import { uiFallbackText } from './parts'

export const MAX_FALLBACK_SOURCE_CHARS = 2000

export type BlockFailure = DecodeErrorCode | RenderFailure

export interface BlockResult {
  items: StreamItem[]
  rendered: number
  failure?: BlockFailure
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

export function renderBlock(
  source: string,
  format: OutputFormat,
  render: RenderSession,
  context: RenderContext
): BlockResult {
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
  const items: StreamItem[] = []
  let rendered = 0
  let failed: { failure: BlockFailure; component: UiComponent } | undefined
  for (const { component, args } of decoded.items) {
    const outcome = render.accept(component, args, context)
    if (outcome.item) {
      items.push(outcome.item)
      rendered++
    } else if (outcome.fallbackText) {
      items.push(uiFallbackText(outcome.fallbackText))
    } else if (outcome.failure && !failed) {
      failed = { failure: outcome.failure, component }
    }
  }
  if (!failed) return { items, rendered }
  return {
    items: [...items, ...fallbackItems(source, format, failed.failure, failed.component)],
    rendered,
    failure: failed.failure,
  }
}
