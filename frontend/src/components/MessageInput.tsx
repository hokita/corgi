import { useState, useRef, useEffect } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowUp, faStop } from '@fortawesome/free-solid-svg-icons'
import Button from './Button'

interface Props {
  onSend: (message: string) => void
  disabled: boolean
  stoppable?: boolean
  onStop?: () => void
  initialText?: string
  onDraftChange?: (text: string) => void
}

export default function MessageInput({
  onSend,
  disabled,
  stoppable = false,
  onStop,
  initialText = '',
  onDraftChange,
}: Props) {
  const [text, setText] = useState(initialText)

  function updateText(next: string) {
    setText(next)
    onDraftChange?.(next)
  }
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!disabled) textareaRef.current?.focus()
  }, [disabled])

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    textarea.style.height = 'auto'
    textarea.style.height = `${textarea.scrollHeight}px`
  }, [text])

  function handleKeyDown(e: React.KeyboardEvent) {
    const isMobile = navigator.maxTouchPoints > 0
    if (e.key === 'Enter' && !e.shiftKey && !isMobile) {
      e.preventDefault()
      handleSend()
    }
  }

  function handleSend() {
    const trimmed = text.trim()
    if (!trimmed || disabled) return
    onSend(trimmed)
    updateText('')
    textareaRef.current?.focus()
  }

  return (
    <div className="p-3 pb-[max(12px,env(safe-area-inset-bottom))] bg-white">
      <div className="mx-auto w-full max-w-[760px] flex gap-2">
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => updateText(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          placeholder="Message corgi"
          rows={1}
          className="flex-1 resize-none border border-gray-300 rounded-container px-3.5 py-2.5 text-base font-[inherit] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 max-h-40 overflow-y-auto"
        />
        {stoppable ? (
          <Button
            variant="primary"
            shape="round"
            onClick={onStop}
            className="w-10 h-10 text-base shrink-0 self-end"
            aria-label="Stop response"
          >
            <FontAwesomeIcon icon={faStop} />
          </Button>
        ) : (
          <Button
            variant="primary"
            shape="round"
            onClick={handleSend}
            disabled={disabled || !text.trim()}
            className="w-10 h-10 text-lg shrink-0 self-end"
            aria-label="Send message"
          >
            <FontAwesomeIcon icon={faArrowUp} />
          </Button>
        )}
      </div>
    </div>
  )
}
