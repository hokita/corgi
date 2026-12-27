import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import MarkdownMessage from '../MarkdownMessage'

const COPIED_MS = 2000
export const MIN_SCALE = 0.75

interface Props {
  testId: string
  title: string
  caption: string | null
  outline: string
  mermaid: string
  children: ReactNode | null
}

export default function DiagramFrame({
  testId,
  title,
  caption,
  outline,
  mermaid,
  children,
}: Props) {
  const [showList, setShowList] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])

  async function copy() {
    await navigator.clipboard.writeText(mermaid)
    setCopied(true)
  }

  const drawn = children !== null
  return (
    <div
      data-testid={testId}
      className="w-full max-w-full rounded-container border border-gray-200 bg-white overflow-hidden"
    >
      <div aria-hidden="true" className="px-3 pt-2.5 text-sm font-semibold text-gray-900">
        {title}
      </div>
      {drawn && <div className="overflow-x-auto px-2 pt-2">{children}</div>}
      {(showList || !drawn) && (
        <div data-testid="diagram-list" className="px-3 pt-2 text-sm">
          <MarkdownMessage content={outline} explicitLinksOnly />
        </div>
      )}
      {caption && <div className="px-3 pt-1 text-xs text-gray-500">{caption}</div>}
      <div className="flex gap-4 px-3 py-2 text-xs font-medium text-accent">
        <button
          type="button"
          aria-expanded={showList}
          disabled={!drawn}
          onClick={() => setShowList((v) => !v)}
          className="hover:underline disabled:text-gray-400"
        >
          {showList ? 'Hide list' : 'Show as list'}
        </button>
        <button type="button" onClick={copy} className="hover:underline">
          {copied ? 'Copied!' : 'Copy as Mermaid'}
        </button>
      </div>
    </div>
  )
}
