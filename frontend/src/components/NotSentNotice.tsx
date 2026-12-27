import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCircleExclamation } from '@fortawesome/free-solid-svg-icons'

interface Props {
  onRetry: () => void
  disabled: boolean
}

export default function NotSentNotice({ onRetry, disabled }: Props) {
  return (
    <div role="alert" className="mt-1 flex items-center gap-2 text-xs text-red-700">
      <FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" />
      Not sent
      <button
        onClick={onRetry}
        disabled={disabled}
        className="bg-transparent border-none p-0 font-medium text-gray-900 underline cursor-pointer disabled:text-gray-500 disabled:cursor-not-allowed"
      >
        Retry
      </button>
    </div>
  )
}
