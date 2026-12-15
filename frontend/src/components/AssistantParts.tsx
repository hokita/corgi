import { Suspense, lazy, useState } from 'react'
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

const UiPartView = lazy(() => import('./ui/UiPartView'))

const BALLOON =
  'px-3.5 py-2.5 text-sm leading-relaxed break-words max-w-full bg-gray-200 text-gray-900 rounded-[18px_18px_18px_4px]'
const ROW = 'flex items-center gap-1.5 px-1 py-0.5 text-xs text-gray-500'

type Block = { kind: 'activities'; parts: ActivityPart[] } | { kind: 'part'; part: Part }

function toBlocks(parts: Part[]): Block[] {
  const blocks: Block[] = []
  for (const part of [...parts].sort((a, b) => a.index - b.index)) {
    const last = blocks[blocks.length - 1]
    if (part.type === 'activity' && last?.kind === 'activities') last.parts.push(part)
    else if (part.type === 'activity') blocks.push({ kind: 'activities', parts: [part] })
    else blocks.push({ kind: 'part', part })
  }
  return blocks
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
      {toBlocks(parts).map((block, position) => {
        if (block.kind === 'activities') {
          return <ActivityGroup key={block.parts[0].id} parts={block.parts} />
        }
        const { part } = block
        if (part.type === 'text') {
          if (!part.text) return null
          return (
            <div key={part.id} data-testid="message-balloon-assistant" className={BALLOON}>
              <MarkdownMessage content={part.text} />
            </div>
          )
        }
        if (part.type === 'reasoning') return <ReasoningRow key={part.id} part={part} />
        if (part.type === 'sources') return <SourcesBlock key={part.id} part={part} />
        if (part.type === 'ui') {
          return (
            <Suspense key={part.id} fallback={null}>
              <UiPartView part={part} />
            </Suspense>
          )
        }
        if (part.type === 'notice') {
          return (
            <div key={part.id} data-testid="notice" className={`${ROW} italic`}>
              {part.text}
            </div>
          )
        }
        const fallback = fallbackTextOf(part)
        if (!fallback) return null
        return (
          <div key={`fallback-${position}`} data-testid="part-fallback" className={BALLOON}>
            <MarkdownMessage content={fallback} />
          </div>
        )
      })}
    </div>
  )
}
