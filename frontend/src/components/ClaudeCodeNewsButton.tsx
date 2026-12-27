import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import Button from './Button'
import { faNewspaper } from '@fortawesome/free-solid-svg-icons'

interface Props {
  onSend: (text: string) => void
  disabled: boolean
}

export default function ClaudeCodeNewsButton({ onSend, disabled }: Props) {
  return (
    <Button
      variant="secondary"
      onClick={() => !disabled && onSend("What's new from Anthropic and Claude Code?")}
      disabled={disabled}
      className="px-4 py-2 text-sm"
    >
      <FontAwesomeIcon icon={faNewspaper} /> Claude Code News
    </Button>
  )
}
