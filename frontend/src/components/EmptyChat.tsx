import ClaudeCodeNewsButton from './ClaudeCodeNewsButton'
import MorningBriefingButton from './MorningBriefingButton'

export function EmptyChatHeading() {
  return (
    <div className="flex-1 flex flex-col justify-end items-center px-4 pb-4">
      <h1 className="text-2xl font-semibold text-gray-900 text-balance text-center">
        Start a conversation
      </h1>
    </div>
  )
}

interface StartersProps {
  onStarter: (text: string) => void
  disabled: boolean
}

export function EmptyChatStarters({ onStarter, disabled }: StartersProps) {
  return (
    <div className="flex-1 flex flex-wrap justify-center content-start gap-2 px-4 pt-1">
      <MorningBriefingButton onSend={onStarter} disabled={disabled} />
      <ClaudeCodeNewsButton onSend={onStarter} disabled={disabled} />
    </div>
  )
}
