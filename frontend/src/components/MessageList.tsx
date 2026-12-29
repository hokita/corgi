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
  title?: string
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
const BALLOON_BASE = 'text-sm leading-relaxed break-words max-w-full text-gray-900'
const BALLOON_USER = 'px-3.5 py-2.5 bg-gray-100 rounded-container whitespace-pre-wrap'
const BALLOON_ASSISTANT = 'w-full'

function richPartsOf(m: Message): Part[] | undefined {
  return m.role === 'assistant' &&
    m.parts?.some((p) => p.type !== 'text') &&
    canRenderParts(m.parts)
    ? m.parts
    : undefined
}

export default function MessageList({
  title = '',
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
      className="flex-1 overflow-y-auto p-4"
    >
      <div className="mx-auto w-full max-w-[760px] flex flex-col gap-3">
        {title && <h1 className="text-base font-semibold text-gray-900 lg:hidden">{title}</h1>}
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
          const width = m.role === 'user' ? 'max-w-[80%]' : 'w-full'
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
                    className="mt-1 -ml-2 flex items-center gap-1 px-2 py-0.5 text-xs text-gray-500 hover:text-gray-700 transition-colors motion-reduce:transition-none rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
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
    </div>
  )
}
