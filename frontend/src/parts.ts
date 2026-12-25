import type { Message, Part, PartEvent, ReasoningPart } from './types'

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
      if (p.type === 'notice' && p.fallbackText) return `\n\n${p.fallbackText}\n\n`
      return ''
    })
    .join('')
}

export function foldReasoning(parts: Part[]): Part[] {
  const sorted = [...parts].sort((a, b) => a.index - b.index)
  const thoughts = sorted.filter((p): p is ReasoningPart => p.type === 'reasoning')
  if (thoughts.length < 2) return parts
  const [first] = thoughts
  const folded: ReasoningPart = {
    ...first,
    summary: thoughts
      .map((p) => p.summary)
      .filter((summary) => summary.trim() !== '')
      .join('\n\n'),
  }
  if (first.durationMs !== undefined) {
    folded.durationMs = thoughts.reduce((sum, p) => sum + (p.durationMs ?? 0), 0)
  }
  return sorted.flatMap((p): Part[] => {
    if (p === first) return [folded]
    return p.type === 'reasoning' ? [] : [p]
  })
}

function showsSomething(part: Part): boolean {
  if (part.type === 'text') return part.text.trim() !== ''
  if (part.type === 'sources') return part.sources.length > 0 || part.attribution !== undefined
  return true
}

function lastShownAnswerIndex(sorted: Part[]): number {
  const answers = sorted.filter((p) => p.type !== 'reasoning' && showsSomething(p))
  return answers.length > 0 ? answers[answers.length - 1].index : -1
}

export function splitTrailingReasoning(parts: Part[]): { rest: Part[]; thinking: string } {
  const sorted = [...parts].sort((a, b) => a.index - b.index)
  const after = lastShownAnswerIndex(sorted)
  const trailing = (p: Part): p is ReasoningPart => p.type === 'reasoning' && p.index > after
  return {
    rest: sorted.filter((p) => !trailing(p)),
    thinking: sorted
      .filter(trailing)
      .map((p) => p.summary)
      .filter((summary) => summary.trim() !== '')
      .join('\n\n'),
  }
}

export function reasoningPreview(summary: string): { title?: string; tail: string } {
  const headings = [...summary.matchAll(/\*\*([^*]+)\*\*/g)]
  const latest = headings[headings.length - 1]
  const body = latest ? summary.slice((latest.index ?? 0) + latest[0].length) : summary
  const tail = body.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()
  return latest ? { title: latest[1].trim(), tail } : { tail }
}

export function awaitsContent(message: Message): boolean {
  if (!message.parts?.length) return message.content.trim() === ''
  const shown = [...message.parts].sort((a, b) => a.index - b.index).filter(showsSomething)
  const last = shown[shown.length - 1]
  if (!last) return true
  if (last.type === 'reasoning') return true
  if (last.type === 'activity') return last.status !== 'running'
  return last.type === 'ui'
}
