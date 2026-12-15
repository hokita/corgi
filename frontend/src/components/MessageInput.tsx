import { useState, useRef, useEffect } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowUp, faStop } from '@fortawesome/free-solid-svg-icons'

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
  }

  return (
    <div className="flex gap-2 p-3 pb-[max(12px,env(safe-area-inset-bottom))] border-t border-gray-200 bg-white">
      <textarea
        ref={textareaRef}
        value={text}
        onChange={(e) => updateText(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        placeholder="Message..."
        rows={1}
        className="flex-1 resize-none border border-gray-200 rounded-[20px] px-3.5 py-2.5 text-base outline-none font-[inherit] disabled:opacity-50 max-h-40 overflow-y-auto"
      />
      {stoppable ? (
        <button
          onClick={onStop}
          className="w-10 h-10 rounded-full bg-gray-900 border-none text-white text-base cursor-pointer shrink-0 self-end"
          aria-label="Stop response"
        >
          <FontAwesomeIcon icon={faStop} />
        </button>
      ) : (
        <button
          onClick={handleSend}
          disabled={disabled || !text.trim()}
          className="w-10 h-10 rounded-full bg-[#0084ff] border-none text-white text-lg cursor-pointer shrink-0 self-end disabled:opacity-40 disabled:cursor-not-allowed"
          aria-label="Send message"
        >
          <FontAwesomeIcon icon={faArrowUp} />
        </button>
      )}
    </div>
  )
}
