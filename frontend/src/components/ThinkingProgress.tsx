import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faSpinner } from '@fortawesome/free-solid-svg-icons'

interface Props {
  step?: string | null
}

export default function ThinkingProgress({ step }: Props) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid="thinking-indicator"
      className="flex items-center gap-1.5 px-1 py-0.5 text-xs text-gray-500"
    >
      <FontAwesomeIcon icon={faSpinner} spin className="w-3 h-3" />
      <span>{step ?? 'Thinking…'}</span>
    </div>
  )
}
