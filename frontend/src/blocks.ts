import type { ActivityPart, Part, ReasoningPart, SourcesPart } from './types'
import { fallbackTextOf, foldReasoning } from './parts'

export type Block =
  | { kind: 'activities'; parts: ActivityPart[] }
  | { kind: 'bubble'; parts: Part[] }
  | { kind: 'part'; part: ReasoningPart | SourcesPart }

function endsBubble(part: Part): part is ActivityPart | ReasoningPart | SourcesPart {
  return part.type === 'activity' || part.type === 'reasoning' || part.type === 'sources'
}

function showsInBubble(part: Part): boolean {
  if (part.type === 'text') return part.text.trim() !== ''
  if (part.type === 'ui' || part.type === 'notice') return true
  return fallbackTextOf(part) !== undefined
}

export function toBlocks(parts: Part[]): Block[] {
  const blocks: Block[] = []
  for (const part of [...foldReasoning(parts)].sort((a, b) => a.index - b.index)) {
    const last = blocks[blocks.length - 1]
    if (!endsBubble(part)) {
      if (!showsInBubble(part)) continue
      if (last?.kind === 'bubble') last.parts.push(part)
      else blocks.push({ kind: 'bubble', parts: [part] })
    } else if (part.type === 'activity') {
      if (last?.kind === 'activities') last.parts.push(part)
      else blocks.push({ kind: 'activities', parts: [part] })
    } else {
      blocks.push({ kind: 'part', part })
    }
  }
  return blocks
}

export function hostBubbleIndex(parts: Part[]): number {
  const kinds = toBlocks(parts).map((b) => (b.kind === 'part' ? b.part.type : b.kind))
  const bubble = kinds.lastIndexOf('bubble')
  return bubble > kinds.lastIndexOf('sources') ? bubble : -1
}

export function hasBubble(parts: Part[]): boolean {
  return toBlocks(parts).some((b) => b.kind === 'bubble')
}
