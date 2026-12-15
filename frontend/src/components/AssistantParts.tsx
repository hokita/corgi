import { Suspense, lazy, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCheck,
  faChevronDown,
  faChevronRight,
  faSpinner,
  faTriangleExclamation,
} from '@fortawesome/free-solid-svg-icons'
import type { ActivityPart, Part, ReasoningPart, SourcesPart } from '../types'
import MarkdownMessage from './MarkdownMessage'
import ReasoningRow from './ReasoningRow'
import SourcesBlock from './SourcesBlock'
import { fallbackTextOf, foldReasoning } from '../parts'
import StaleChunkBoundary from '../update/StaleChunkBoundary'
import { uiNoun } from '../update/uiNoun'

const UiPartView = lazy(() => import('./ui/UiPartView'))

const BALLOON =
  'flex flex-col gap-2 min-w-0 px-3.5 py-2.5 text-sm leading-relaxed break-words max-w-full bg-gray-200 text-gray-900 rounded-[18px_18px_18px_4px]'
const ROW = 'flex items-center gap-1.5 px-1 py-0.5 text-xs text-gray-500'

type Block =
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

function toBlocks(parts: Part[]): Block[] {
  const blocks: Block[] = []
  for (const part of [...parts].sort((a, b) => a.index - b.index)) {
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

function BubbleContent({ part }: { part: Part }) {
  if (part.type === 'text') {
    return (
      <div data-testid="assistant-text">
        <MarkdownMessage content={part.text} />
      </div>
    )
  }
  if (part.type === 'ui') {
    return (
      <StaleChunkBoundary noun={uiNoun(part.component)}>
        <Suspense fallback={null}>
          <UiPartView part={part} />
        </Suspense>
      </StaleChunkBoundary>
    )
  }
  if (part.type === 'notice') {
    return (
      <div data-testid="notice" className="text-xs italic text-gray-500">
        {part.text}
      </div>
    )
  }
  return (
    <div data-testid="part-fallback">
      <MarkdownMessage content={fallbackTextOf(part) ?? ''} />
    </div>
  )
}

function Bubble({ parts }: { parts: Part[] }) {
  const wide = parts.some((p) => p.type === 'ui')
  return (
    <div data-testid="message-balloon-assistant" className={`${BALLOON} ${wide ? 'w-full' : ''}`}>
      {parts.map((part) => (
        <BubbleContent key={part.id} part={part} />
      ))}
    </div>
  )
}

function ActivityRow({ part }: { part: ActivityPart }) {
  const running = part.status === 'running'
  const icon = running ? faSpinner : part.status === 'error' ? faTriangleExclamation : faCheck
  return (
    <div data-testid="activity-row" data-status={part.status} aria-busy={running} className={ROW}>
      <FontAwesomeIcon icon={icon} spin={running} className="w-3 h-3" />
      <span>{running ? `${part.label}…` : part.label}</span>
    </div>
  )
}

function ActivityGroup({ parts }: { parts: ActivityPart[] }) {
  const [open, setOpen] = useState(false)
  const running = parts.find((p) => p.status === 'running')
  if (running) return <ActivityRow part={running} />
  if (parts.length === 1) return <ActivityRow part={parts[0]} />
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`${ROW} hover:text-gray-700`}
      >
        <FontAwesomeIcon icon={faCheck} className="w-3 h-3" />
        <span>{`Used ${parts.length} tools`}</span>
        <FontAwesomeIcon icon={open ? faChevronDown : faChevronRight} className="w-2.5 h-2.5" />
      </button>
      {open && (
        <div className="pl-3">
          {parts.map((p) => (
            <ActivityRow key={p.id} part={p} />
          ))}
        </div>
      )}
    </div>
  )
}

export default function AssistantParts({ parts }: { parts: Part[] }) {
  return (
    <div
      className={`flex flex-col items-start gap-1 max-w-full ${parts.some((p) => p.type === 'ui') ? 'w-full' : ''}`}
    >
      {toBlocks(foldReasoning(parts)).map((block) => {
        if (block.kind === 'activities') {
          return <ActivityGroup key={block.parts[0].id} parts={block.parts} />
        }
        if (block.kind === 'bubble') return <Bubble key={block.parts[0].id} parts={block.parts} />
        const { part } = block
        if (part.type === 'reasoning') return <ReasoningRow key={part.id} part={part} />
        return <SourcesBlock key={part.id} part={part} />
      })}
    </div>
  )
}
