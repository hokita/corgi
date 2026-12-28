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
import { toSegments, type BalloonItem } from '../blocks'
import StaleChunkBoundary from '../update/StaleChunkBoundary'
import { uiNoun } from '../update/uiNoun'
import OpenUiPartView from './genui/OpenUiPartView'
import A2uiPartView from './genui/A2uiPartView'

const UiPartView = lazy(() => import('./ui/UiPartView'))

const BALLOON =
  'flex flex-col gap-2 min-w-0 w-full text-sm leading-relaxed break-words text-gray-900'
const ROW = 'flex items-center gap-1.5 px-1 py-0.5 text-xs text-gray-500'

function BubbleContent({ part, messageId }: { part: Part; messageId: string }) {
  if (part.type === 'text') {
    return (
      <div data-testid="assistant-text">
        <MarkdownMessage content={part.text} />
      </div>
    )
  }
  if (part.type === 'ui' && part.component === 'openui') {
    return <OpenUiPartView part={part} messageId={messageId} />
  }
  if (part.type === 'ui' && part.component === 'a2ui') {
    return <A2uiPartView part={part} messageId={messageId} />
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
      <>
        <div data-testid="notice" className="flex items-start gap-1.5 text-xs italic text-gray-500">
          <FontAwesomeIcon icon={faTriangleExclamation} className="mt-0.5" aria-hidden="true" />
          <span>{withoutStoredWarningEmoji(part.text)}</span>
        </div>
        {part.fallbackText && (
          <div data-testid="notice-text-version">
            <MarkdownMessage content={part.fallbackText} externalLinks explicitLinksOnly />
          </div>
        )}
      </>
    )
  }
  return (
    <div data-testid="part-fallback">
      <MarkdownMessage content={fallbackTextOf(part) ?? ''} externalLinks explicitLinksOnly />
    </div>
  )
}

const STORED_WARNING_EMOJI = /^\u26A0\uFE0F?\s*/u

function withoutStoredWarningEmoji(text: string): string {
  return text.replace(STORED_WARNING_EMOJI, '')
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

function Balloon({
  items,
  messageId,
  thinking,
  footer,
}: {
  items: BalloonItem[]
  messageId: string
  thinking?: ReactNode
  footer?: ReactNode
}) {
  return (
    <div data-testid="message-balloon-assistant" className={BALLOON}>
      {items.map((item) => {
        if (item.kind === 'activities')
          return <ActivityGroup key={item.parts[0].id} parts={item.parts} />
        if (item.kind === 'reasoning') return <ReasoningRow key={item.part.id} part={item.part} />
        return item.parts.map((part) => (
          <BubbleContent key={part.id} part={part} messageId={messageId} />
        ))
      })}
      {thinking}
      {footer}
    </div>
  )
}

interface Props {
  parts: Part[]
  messageId?: string
  thinking?: ReactNode
  footer?: ReactNode
}

export default function AssistantParts({ parts, messageId = '', thinking, footer }: Props) {
  const segments = toSegments(parts)
  const endsInBalloon = segments[segments.length - 1]?.kind === 'balloon'
  const last = segments.length - 1
  return (
    <div className="flex flex-col items-start gap-1 w-full">
      {segments.map((segment, i) =>
        segment.kind === 'sources' ? (
          <SourcesBlock key={segment.part.id} part={segment.part} />
        ) : (
          <Balloon
            key={`balloon-${i}`}
            items={segment.items}
            messageId={messageId}
            thinking={i === last ? thinking : undefined}
            footer={i === last ? footer : undefined}
          />
        )
      )}
      {!endsInBalloon && (thinking || footer) && (
        <Balloon items={[]} messageId={messageId} thinking={thinking} footer={footer} />
      )}
    </div>
  )
}
