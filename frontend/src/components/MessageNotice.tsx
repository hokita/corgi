import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCircleExclamation } from '@fortawesome/free-solid-svg-icons'

interface Props {
  text: string
  actionLabel: string
  onAction: () => void
  disabled: boolean
}

export default function MessageNotice({ text, actionLabel, onAction, disabled }: Props) {
  return (
    <div role="alert" className="mt-1 flex items-center gap-2 text-xs text-red-700">
      <FontAwesomeIcon icon={faCircleExclamation} aria-hidden="true" />
      {text}
      <button
        onClick={onAction}
        disabled={disabled}
        className="bg-transparent border-none p-0 font-medium text-gray-900 underline cursor-pointer disabled:text-gray-500 disabled:cursor-not-allowed"
      >
        {actionLabel}
      </button>
    </div>
  )
}
