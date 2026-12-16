import { useEffect, useRef, useState } from 'react'
import type { Message, Part } from '../types'
import { awaitsContent, canRenderParts, splitTrailingReasoning } from '../parts'
import { hasBubble, hostBubbleIndex } from '../blocks'
import MarkdownMessage from './MarkdownMessage'
import AssistantParts from './AssistantParts'
import SuggestionButtons from './SuggestionButtons'
import ThinkingProgress from './ThinkingProgress'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCheck, faCopy } from '@fortawesome/free-solid-svg-icons'

interface Props {
  messages: Message[]
  onSuggestionClick?: (text: string) => void
  currentStep?: string | null
  streaming?: boolean
}

const BALLOON_BASE = 'px-3.5 py-2.5 text-sm leading-relaxed break-words max-w-full'
const BALLOON_USER = 'bg-[#0084ff] text-white rounded-[18px_18px_4px_18px] whitespace-pre-wrap'
const AT_BOTTOM_PX = 40
const PIN_MARGIN_PX = 16
const BALLOON_ASSISTANT = 'bg-gray-200 text-gray-900 rounded-[18px_18px_18px_4px]'

function richPartsOf(m: Message): Part[] | undefined {
  return m.role === 'assistant' &&
    m.parts?.some((p) => p.type !== 'text') &&
    canRenderParts(m.parts)
    ? m.parts
    : undefined
}

function hostsThinking(m: Message): boolean {
  const parts = richPartsOf(m)
  return parts ? hostBubbleIndex(parts) !== -1 : m.content !== ''
}

function followUpHostIndex(messages: Message[], streaming: boolean): number {
  if (!streaming || messages.length < 3) return -1
  const [previous, followUp, reply] = messages.slice(-3)
  const waiting =
    previous.role === 'assistant' &&
    followUp.role === 'user' &&
    reply.role === 'assistant' &&
    awaitsContent(reply) &&
    !hasBubble(reply.parts ?? [])
  return waiting && hostsThinking(previous) ? messages.length - 3 : -1
}

export default function MessageList({
  messages,
  onSuggestionClick,
  currentStep,
  streaming = false,
}: Props) {
  const bottomRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const sectionRef = useRef<HTMLDivElement>(null)
  const followSectionRef = useRef(true)
  const pinnedTopRef = useRef<number | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const atBottomRef = useRef(true)
  const userCount = messages.filter((m) => m.role === 'user').length
  const userCountRef = useRef(userCount)

  useEffect(() => {
    const sent = userCount > userCountRef.current
    userCountRef.current = userCount
    if (sent) followSectionRef.current = true
    const section = sectionRef.current
    const list = listRef.current
    const bottom = bottomRef.current
    if (section && list && bottom) {
      const needed =
        bottom.getBoundingClientRect().bottom - section.getBoundingClientRect().top + PIN_MARGIN_PX
      if (needed > list.clientHeight) {
        if (followSectionRef.current) {
          section.scrollIntoView({ block: 'start', behavior: 'instant' })
          pinnedTopRef.current = list.scrollTop
        }
        return
      }
    }
    pinnedTopRef.current = null
    bottom?.scrollIntoView({ block: 'end', behavior: sent ? 'instant' : 'smooth' })
  }, [messages, currentStep, userCount])

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    function repin() {
      if (atBottomRef.current)
        bottomRef.current?.scrollIntoView({ block: 'end', behavior: 'instant' })
    }
    viewport.addEventListener('resize', repin)
    return () => viewport.removeEventListener('resize', repin)
  }, [])

  function trackBottom(e: React.UIEvent<HTMLDivElement>) {
    const list = e.currentTarget
    atBottomRef.current = list.scrollHeight - list.scrollTop - list.clientHeight <= AT_BOTTOM_PX
    if (pinnedTopRef.current !== null && Math.abs(list.scrollTop - pinnedTopRef.current) > 1)
      followSectionRef.current = false
  }

  const hostIndex = followUpHostIndex(messages, streaming)
  const lastParts = messages.length > 0 ? richPartsOf(messages[messages.length - 1]) : undefined
  const hostedThinking =
    hostIndex === -1 ? null : (
      <div
        ref={sectionRef}
        data-testid="hosted-thinking"
        style={{ scrollMarginTop: PIN_MARGIN_PX }}
      >
        <ThinkingProgress
          inline
          step={currentStep}
          reasoning={lastParts ? splitTrailingReasoning(lastParts).thinking : ''}
        />
      </div>
    )

  async function handleCopy(content: string, id: string) {
    await navigator.clipboard.writeText(content)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
  }

  return (
    <div
      ref={listRef}
      data-testid="message-list"
      onScroll={trackBottom}
      className="flex-1 overflow-y-auto p-4 flex flex-col gap-3"
    >
      {messages.map((m, i) => {
        const nextMsg = messages[i + 1]
        const hasFollowUp = nextMsg?.role === 'user'
        const selectedItem =
          hasFollowUp && m.suggestions?.includes(nextMsg.content) ? nextMsg.content : undefined
        const isLastAssistant = i === messages.length - 1 && m.role === 'assistant'
        const waiting = streaming && isLastAssistant && awaitsContent(m)
        const thinking = waiting && hostIndex === -1
        const trailer = i === hostIndex ? hostedThinking : null
        const richParts = richPartsOf(m)
        const { rest: shownParts, thinking: reasoning } =
          waiting && richParts
            ? splitTrailingReasoning(richParts)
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
              {shownParts && shownParts.length > 0 && (
                <AssistantParts parts={shownParts} trailer={trailer} />
              )}
              {!richParts && m.content !== '' && (
                <div
                  data-testid={`message-balloon-${m.role}`}
                  className={`${BALLOON_BASE} ${m.role === 'user' ? BALLOON_USER : BALLOON_ASSISTANT}`}
                >
                  {m.role === 'user' ? m.content : <MarkdownMessage content={m.content} />}
                  {trailer && <div className="mt-2">{trailer}</div>}
                </div>
              )}
              {thinking && <ThinkingProgress step={currentStep} reasoning={reasoning} />}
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
      <div ref={bottomRef} data-testid="message-list-end" />
    </div>
  )
}
