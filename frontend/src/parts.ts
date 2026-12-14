import type { Part, PartEvent } from './types'

export function applyPartEvent(parts: Part[], event: PartEvent): Part[] {
  switch (event.type) {
    case 'part.start':
    case 'part.end': {
      const others = parts.filter((p) => p.index !== event.index)
      return [...others, { ...event.part, index: event.index }].sort((a, b) => a.index - b.index)
    }
    case 'part.delta':
      return parts.map((p) =>
        p.index === event.index && p.type === 'text' ? { ...p, text: p.text + event.delta.text } : p
      )
  }
}

export function endRunningActivities(parts: Part[]): Part[] {
  return parts.map((p) =>
    p.type === 'activity' && p.status === 'running' ? { ...p, status: 'error' } : p
  )
}

export function textOf(parts: Part[]): string {
  return [...parts]
    .sort((a, b) => a.index - b.index)
    .map((p) => (p.type === 'text' ? p.text : ''))
    .join('')
}
