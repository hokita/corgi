import { useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faChevronDown, faChevronRight, faSpinner } from '@fortawesome/free-solid-svg-icons'
import type { ReasoningPart } from '../types'
import MarkdownMessage from './MarkdownMessage'

const ROW = 'flex items-center gap-1.5 px-1 py-0.5 text-xs text-gray-500'

function latestHeading(summary: string): string | undefined {
  const headings = [...summary.matchAll(/\*\*([^*]+)\*\*/g)]
  if (headings.length > 0) return headings[headings.length - 1][1].trim()
  const paragraphs = summary.split(/\n\s*\n/).filter((p) => p.trim())
  return paragraphs[paragraphs.length - 1]?.split('\n')[0].trim()
}

export default function ReasoningRow({ part }: { part: ReasoningPart }) {
  const [open, setOpen] = useState(false)
  if (part.durationMs === undefined) {
    const heading = latestHeading(part.summary)
    return (
      <div data-testid="reasoning-row" aria-busy="true" className={ROW}>
        <FontAwesomeIcon icon={faSpinner} spin className="w-3 h-3" />
        <span>{heading ? `Thinking… ${heading}` : 'Thinking…'}</span>
      </div>
    )
  }
  const label = `Thought for ${Math.max(1, Math.round(part.durationMs / 1000))}s`
  if (!part.summary) {
    return (
      <div data-testid="reasoning-row" aria-busy="false" className={ROW}>
        {label}
      </div>
    )
  }
  return (
    <div data-testid="reasoning-row" aria-busy="false" className="max-w-full">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`${ROW} hover:text-gray-700`}
      >
        <span>{label}</span>
        <FontAwesomeIcon icon={open ? faChevronDown : faChevronRight} className="w-2.5 h-2.5" />
      </button>
      {open && (
        <div className="ml-1 pl-3 border-l-2 border-gray-200 text-xs text-gray-600">
          <MarkdownMessage content={part.summary} />
        </div>
      )}
    </div>
  )
}
