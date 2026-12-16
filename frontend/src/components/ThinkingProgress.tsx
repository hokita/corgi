import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faSpinner } from '@fortawesome/free-solid-svg-icons'
import { reasoningPreview } from '../parts'

interface Props {
  step?: string | null
  reasoning?: string
}

const DIVIDED =
  '[&:not(:first-child)]:pt-2 [&:not(:first-child)]:border-t [&:not(:first-child)]:border-gray-300'

function ReasoningPreview({ summary }: { summary: string }) {
  const { title, tail } = reasoningPreview(summary)
  return (
    <div data-testid="thinking-reasoning" className="flex flex-col gap-0.5 min-w-0">
      {title && (
        <div data-testid="thinking-title" className="font-medium text-gray-700 break-words">
          {title}
        </div>
      )}
      {tail && (
        <div
          data-testid="thinking-tail"
          className="flex flex-col justify-end max-h-[4.5em] overflow-hidden text-xs leading-[1.5] text-gray-600 break-words"
        >
          <p className="min-w-0">{tail}</p>
        </div>
      )}
    </div>
  )
}

export default function ThinkingProgress({ step, reasoning }: Props) {
  return (
    <div
      data-testid="thinking-indicator"
      className={`flex flex-col gap-1 min-w-0 max-w-full text-sm leading-relaxed text-gray-600 ${DIVIDED}`}
    >
      <div role="status" aria-live="polite" aria-busy="true" className="flex items-center gap-2">
        <FontAwesomeIcon icon={faSpinner} spin className="w-3.5 h-3.5" />
        <span>{step ?? 'Thinking…'}</span>
      </div>
      {reasoning && <ReasoningPreview summary={reasoning} />}
    </div>
  )
}
