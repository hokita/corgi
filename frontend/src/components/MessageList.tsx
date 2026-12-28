import { useEffect, useRef, useState } from 'react'
import type { Message, Part } from '../types'
import { awaitsContent, canRenderParts, splitTrailingReasoning } from '../parts'
import MarkdownMessage from './MarkdownMessage'
import AssistantParts from './AssistantParts'
import SuggestionButtons from './SuggestionButtons'
import ThinkingProgress from './ThinkingProgress'
import ModeBadge from './ModeBadge'
import MessageNotice from './MessageNotice'
import { showsModeBadge } from '../outputMode'
import { useBottomFollow } from './useBottomFollow'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCheck, faCopy } from '@fortawesome/free-solid-svg-icons'

interface Props {
  messages: Message[]
  onSuggestionClick?: (text: string) => void
  onRetry?: (message: Message) => void
  onAskAgain?: (message: Message) => void
  onLoadAgain?: (message: Message) => void
  currentStep?: string | null
  streaming?: boolean
  conversationId?: string | null
}

const COPIED_MS = 2000
const BALLOON_BASE = 'px-3.5 py-2.5 text-sm leading-relaxed break-words max-w-full'
const BALLOON_USER = 'bg-[#0084ff] text-white rounded-[18px_18px_4px_18px] whitespace-pre-wrap'
const BALLOON_ASSISTANT = 'bg-gray-200 text-gray-900 rounded-[18px_18px_18px_4px]'

function richPartsOf(m: Message): Part[] | undefined {
  return m.role === 'assistant' &&
    m.parts?.some((p) => p.type !== 'text') &&
    canRenderParts(m.parts)
    ? m.parts
    : undefined
}

export default function MessageList({
  messages,
  onSuggestionClick,
  onRetry,
  onAskAgain,
  onLoadAgain,
  currentStep,
  streaming = false,
  conversationId = null,
}: Props) {
  const { listRef, pin, handlers } = useBottomFollow()
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const userCount = messages.filter((m) => m.role === 'user').length
  const userCountRef = useRef(userCount)
  const conversationRef = useRef(conversationId)

  useEffect(() => {
    const sent = userCount > userCountRef.current
    const switched = conversationRef.current !== null && conversationId !== conversationRef.current
    userCountRef.current = userCount
    conversationRef.current = conversationId
    pin(sent || switched)
  }, [messages, currentStep, userCount, conversationId, pin])

  useEffect(() => {
    if (copiedId === null) return
    const timer = setTimeout(() => setCopiedId(null), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copiedId])

  async function handleCopy(content: string, id: string) {
    await navigator.clipboard.writeText(content)
    setCopiedId(id)
  }

  return (
    <div
      ref={listRef}
      data-testid="message-list"
      {...handlers}
      className="flex-1 overflow-y-auto p-4 flex flex-col gap-3"
    >
      {messages.map((m, i) => {
        const nextMsg = messages[i + 1]
        const hasFollowUp = nextMsg?.role === 'user'
        const selectedItem =
          hasFollowUp && m.suggestions?.includes(nextMsg.content) ? nextMsg.content : undefined
        const isLastAssistant = i === messages.length - 1 && m.role === 'assistant'
        const waiting = streaming && isLastAssistant && awaitsContent(m)
        const richParts = richPartsOf(m)
        const { rest: shownParts, thinking: reasoning } = waiting
          ? splitTrailingReasoning(m.parts ?? [])
          : { rest: richParts, thinking: '' }
        const width = richParts?.some((p) => p.type === 'ui') ? 'w-full' : 'max-w-[80%]'
        return (
          <div
            key={m.id}
            className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`${width} group relative ${m.role === 'assistant' ? 'flex flex-col items-start' : ''}`}
            >
              {shownParts && (shownParts.length > 0 || waiting) && (
                <AssistantParts
                  parts={shownParts}
                  messageId={m.id}
                  footer={showsModeBadge(m.outputMode) && <ModeBadge mode={m.outputMode} />}
                  thinking={
                    waiting && <ThinkingProgress step={currentStep} reasoning={reasoning} />
                  }
                />
              )}
              {!richParts && !waiting && m.content !== '' && (
                <div
                  data-testid={`message-balloon-${m.role}`}
                  className={`${BALLOON_BASE} ${m.role === 'user' ? BALLOON_USER : BALLOON_ASSISTANT}`}
                >
                  {m.role === 'user' ? (
                    m.content
                  ) : (
                    <>
                      <MarkdownMessage content={m.content} />
                      <ModeBadge mode={m.outputMode} />
                    </>
                  )}
                </div>
              )}
              {m.role === 'assistant' && m.content !== '' && (
                <button
                  onClick={() => handleCopy(m.content, m.id)}
                  className="mt-1 flex items-center gap-1 px-2 py-0.5 text-xs text-gray-400 hover:text-gray-600 transition-opacity duration-150 rounded opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
                  title="Copy answer"
                >
                  {copiedId === m.id ? (
                    <>
                      <FontAwesomeIcon icon={faCheck} className="w-3.5 h-3.5" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <FontAwesomeIcon icon={faCopy} className="w-3.5 h-3.5" />
                      Copy
                    </>
                  )}
                </button>
              )}
            </div>
            {m.unsent && onRetry && (
              <MessageNotice
                text="Not sent"
                actionLabel="Retry"
                onAction={() => onRetry(m)}
                disabled={streaming}
              />
            )}
            {m.pendingReconcile?.loadFailed && onLoadAgain && (
              <MessageNotice
                text="Sent, but the conversation didn't load"
                actionLabel="Load again"
                onAction={() => onLoadAgain(m)}
                disabled={streaming}
              />
            )}
            {m.unanswered && onAskAgain && (
              <MessageNotice
                text="The reply was interrupted"
                actionLabel="Ask again"
                onAction={() => onAskAgain(m)}
                disabled={streaming}
              />
            )}
            {m.role === 'assistant' && m.suggestions && m.suggestions.length > 0 && (
              <SuggestionButtons
                items={m.suggestions}
                selectedItem={selectedItem}
                disabled={hasFollowUp}
                onSelect={onSuggestionClick ?? (() => {})}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
