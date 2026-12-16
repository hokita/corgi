import type { ActivityPart, Part, ReasoningPart, SourcesPart } from './types'
import { fallbackTextOf, foldReasoning } from './parts'

export type BalloonItem =
  | { kind: 'activities'; parts: ActivityPart[] }
  | { kind: 'content'; parts: Part[] }
  | { kind: 'reasoning'; part: ReasoningPart }

export type Segment =
  | { kind: 'balloon'; items: BalloonItem[] }
  | { kind: 'sources'; part: SourcesPart }

function showsInBubble(part: Part): boolean {
  if (part.type === 'text') return part.text.trim() !== ''
  if (part.type === 'ui' || part.type === 'notice') return true
  return fallbackTextOf(part) !== undefined
}

function addItem(items: BalloonItem[], part: Part) {
  const last = items[items.length - 1]
  if (part.type === 'reasoning') {
    items.push({ kind: 'reasoning', part })
  } else if (part.type === 'activity') {
    if (last?.kind === 'activities') last.parts.push(part)
    else items.push({ kind: 'activities', parts: [part] })
  } else if (showsInBubble(part)) {
    if (last?.kind === 'content') last.parts.push(part)
    else items.push({ kind: 'content', parts: [part] })
  }
}

export function toSegments(parts: Part[]): Segment[] {
  const segments: Segment[] = []
  for (const part of [...foldReasoning(parts)].sort((a, b) => a.index - b.index)) {
    if (part.type === 'sources') {
      segments.push({ kind: 'sources', part })
      continue
    }
    const last = segments[segments.length - 1]
    const balloon: Segment = last?.kind === 'balloon' ? last : { kind: 'balloon', items: [] }
    addItem(balloon.items, part)
    if (balloon !== last && balloon.items.length > 0) segments.push(balloon)
  }
  return segments
}
