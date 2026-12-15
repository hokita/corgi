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
      className="flex items-center gap-2 px-3.5 py-2.5 text-sm leading-relaxed bg-gray-200 text-gray-600 rounded-[18px_18px_18px_4px]"
    >
      <FontAwesomeIcon icon={faSpinner} spin className="w-3.5 h-3.5" />
      <span>{step ?? 'Thinking…'}</span>
    </div>
  )
}
