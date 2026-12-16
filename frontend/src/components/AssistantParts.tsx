import { Suspense, lazy, useState, type ReactNode } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCheck,
  faChevronDown,
  faChevronRight,
  faSpinner,
  faTriangleExclamation,
} from '@fortawesome/free-solid-svg-icons'
import type { ActivityPart, Part } from '../types'
import MarkdownMessage from './MarkdownMessage'
import ReasoningRow from './ReasoningRow'
import SourcesBlock from './SourcesBlock'
import { fallbackTextOf } from '../parts'
import { hostBubbleIndex, toBlocks } from '../blocks'
import StaleChunkBoundary from '../update/StaleChunkBoundary'
import { uiNoun } from '../update/uiNoun'

const UiPartView = lazy(() => import('./ui/UiPartView'))

const BALLOON =
  'flex flex-col gap-2 min-w-0 px-3.5 py-2.5 text-sm leading-relaxed break-words max-w-full bg-gray-200 text-gray-900 rounded-[18px_18px_18px_4px]'
const ROW = 'flex items-center gap-1.5 px-1 py-0.5 text-xs text-gray-500'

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

function Bubble({ parts, trailer }: { parts: Part[]; trailer?: ReactNode }) {
  const wide = parts.some((p) => p.type === 'ui')
  return (
    <div data-testid="message-balloon-assistant" className={`${BALLOON} ${wide ? 'w-full' : ''}`}>
      {parts.map((part) => (
        <BubbleContent key={part.id} part={part} />
      ))}
      {trailer}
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

interface Props {
  parts: Part[]
  trailer?: ReactNode
}

export default function AssistantParts({ parts, trailer }: Props) {
  const host = trailer ? hostBubbleIndex(parts) : -1
  return (
    <div
      className={`flex flex-col items-start gap-1 max-w-full ${parts.some((p) => p.type === 'ui') ? 'w-full' : ''}`}
    >
      {toBlocks(parts).map((block, i) => {
        if (block.kind === 'activities') {
          return <ActivityGroup key={block.parts[0].id} parts={block.parts} />
        }
        if (block.kind === 'bubble') {
          return (
            <Bubble
              key={block.parts[0].id}
              parts={block.parts}
              trailer={i === host ? trailer : undefined}
            />
          )
        }
        const { part } = block
        if (part.type === 'reasoning') return <ReasoningRow key={part.id} part={part} />
        return <SourcesBlock key={part.id} part={part} />
      })}
    </div>
  )
}
