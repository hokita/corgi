import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import Button from './Button'
import { faMugHot } from '@fortawesome/free-solid-svg-icons'

interface Props {
  onSend: (text: string) => void
  disabled: boolean
}

export default function MorningBriefingButton({ onSend, disabled }: Props) {
  return (
    <Button
      variant="secondary"
      onClick={() => !disabled && onSend('Give me a Hacker News Morning Coffee Briefing')}
      disabled={disabled}
      className="px-4 py-2 text-sm"
    >
      <FontAwesomeIcon icon={faMugHot} /> Morning Briefing
    </Button>
  )
}
