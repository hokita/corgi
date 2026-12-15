import type { Part, PartEvent } from './types'

export function applyPartEvent(parts: Part[], event: PartEvent): Part[] {
  switch (event.type) {
    case 'part.start':
    case 'part.end': {
      const others = parts.filter((p) => p.index !== event.index)
      return [...others, { ...event.part, index: event.index }].sort((a, b) => a.index - b.index)
    }
    case 'part.delta':
      return parts.map((p) => {
        if (p.index !== event.index) return p
        if (p.type === 'text') return { ...p, text: p.text + event.delta.text }
        if (p.type === 'reasoning') return { ...p, summary: p.summary + event.delta.text }
        return p
      })
  }
}

export function finishOpenParts(parts: Part[]): Part[] {
  return parts.map((p) => {
    if (p.type === 'activity' && p.status === 'running') return { ...p, status: 'error' }
    if (p.type === 'reasoning' && p.durationMs === undefined) return { ...p, durationMs: 0 }
    return p
  })
}

const KNOWN_PART_TYPES = new Set<string>([
  'text',
  'activity',
  'notice',
  'reasoning',
  'sources',
  'ui',
])

export function fallbackTextOf(part: object): string | undefined {
  return 'fallbackText' in part && typeof part.fallbackText === 'string'
    ? part.fallbackText
    : undefined
}

export function canRenderParts(parts: Part[]): boolean {
  return parts.every((p) => KNOWN_PART_TYPES.has(p.type) || fallbackTextOf(p) !== undefined)
}

export function textOf(parts: Part[]): string {
  return [...parts]
    .sort((a, b) => a.index - b.index)
    .map((p) => {
      if (p.type === 'text') return p.text
      if (p.type === 'ui') return `\n\n${p.fallbackText}\n\n`
      return ''
    })
    .join('')
}
