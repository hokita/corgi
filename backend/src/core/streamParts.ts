import type { StreamItem } from '../providers/AIProvider'
import { inlineNotice } from './notices'
import { PartAssembler, uiFallbackText } from './parts'
import type { PartEvent } from './parts'

export interface PartFeatures {
  activity: boolean
  reasoning: boolean
  sources: boolean
  ui: boolean
}

export function inlineText(item: StreamItem): string | undefined {
  if (typeof item === 'string') return item
  if (item.type === 'notice') {
    return inlineNotice(item.text) + (item.fallbackText ? uiFallbackText(item.fallbackText) : '')
  }
  if (item.type === 'ui') return uiFallbackText(item.fallbackText)
  return undefined
}

export function partEvents(
  parts: PartAssembler,
  item: StreamItem,
  features: PartFeatures,
  components: string[]
): PartEvent[] {
  if (typeof item !== 'string') {
    if (item.type === 'reasoning') return features.reasoning ? parts.reasoning(item.text) : []
    if (item.type === 'sources') return features.sources ? parts.sources(item) : []
    if (item.type === 'ui' && features.ui && components.includes(item.component)) {
      return parts.ui(item)
    }
  }
  if (features.activity && typeof item !== 'string') {
    if (item.type === 'activity') return parts.activity(item)
    if (item.type === 'notice') {
      return parts.notice(item.kind, item.text, {
        source: item.source,
        fallbackText: item.fallbackText,
      })
    }
  }
  const text = inlineText(item)
  return text ? parts.text(text) : []
}
