import { log } from '../log'
import { useEffect, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { api } from '../api'
import type { StreamCallbacks } from '../api'
import type { Conversation, Message, Part } from '../types'
import type { OutputMode } from '../outputMode'
import type { UiAction } from '@shared-ui/actions'
import { applyPartEvent, finishOpenParts, textOf } from '../parts'
import { MessageAlreadySentError } from '../messageAlreadySent'
import { withNamedConversation } from '../conversationRows'

interface UseChatStreamArgs {
  activeId: string | null
  setActiveId: (id: string) => void
  setMessages: Dispatch<SetStateAction<Message[]>>
  setConversations: Dispatch<SetStateAction<Conversation[]>>
  showToast: (msg: string) => void
  onAlreadySent: (conversationId: string, clientMessageId: string) => void
}

export function useChatStream({
  activeId,
  setActiveId,
  setMessages,
  setConversations,
  showToast,
  onAlreadySent,
}: UseChatStreamArgs) {
  const [sending, setSending] = useState(false)
  const [currentStep, setCurrentStep] = useState<string | null>(null)
  const [stoppable, setStoppable] = useState(false)
  const generation = useRef(0)
  const stopCurrent = useRef<(() => void) | null>(null)
  const activeIdRef = useRef(activeId)
  useEffect(() => {
    activeIdRef.current = activeId
  }, [activeId])

  function abandon() {
    generation.current += 1
    stopCurrent.current = null
    setSending(false)
    setCurrentStep(null)
    setStoppable(false)
  }

  function stop() {
    stopCurrent.current?.()
  }

  async function send(
    text: string,
    outputMode: OutputMode,
    action?: UiAction,
    clientMessageId: string = crypto.randomUUID(),
    destination: string | null = activeId
  ) {
    if (sending) return
    const myGeneration = ++generation.current
    const isCurrent = () => generation.current === myGeneration
    const controller = new AbortController()
    setCurrentStep(null)
    setSending(true)
    const userMsg: Message = {
      id: clientMessageId,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    }
    const placeholder: Message = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
      outputMode,
    }
    setMessages((prev) => [...prev, userMsg, placeholder])
    if (destination) {
      setConversations((prev) => prev.map((c) => (c.id === destination ? { ...c, outputMode } : c)))
    }

    const appendChunk = (chunk: string) => {
      if (!isCurrent()) return
      setMessages((prev) => {
        const msgs = [...prev]
        msgs[msgs.length - 1] = {
          ...msgs[msgs.length - 1],
          content: msgs[msgs.length - 1].content + chunk,
        }
        return msgs
      })
    }

    const updateLast = (update: (msg: Message) => Message) => {
      setMessages((prev) => {
        const msgs = [...prev]
        msgs[msgs.length - 1] = update(msgs[msgs.length - 1])
        return msgs
      })
    }

    let conversationId = destination ?? ''
    let messageId: string | undefined
    let accumulated = ''
    let parts: Part[] = []
    let accepted = false

    const endTurn = () => {
      stopCurrent.current = null
      setStoppable(false)
      setCurrentStep(null)
      setSending(false)
    }

    const markNotSent = () => {
      if (!isCurrent()) return
      const unsent = { ...(action && { action }), conversationId: destination, outputMode }
      setMessages((prev) =>
        prev.slice(0, -1).map((m) => (m.id === userMsg.id ? { ...m, unsent } : m))
      )
      endTurn()
    }

    const showStoredTurn = (storedIn: string) => {
      if (!isCurrent()) return
      const pendingReconcile = { conversationId: storedIn, loadFailed: false }
      setMessages((prev) =>
        prev.slice(0, -1).map((m) => (m.id === userMsg.id ? { ...m, pendingReconcile } : m))
      )
      endTurn()
      onAlreadySent(storedIn, clientMessageId)
    }

    const onError = (message: string) => {
      if (!isCurrent()) return
      endTurn()
      if (textOf(parts).trim()) {
        updateLast((msg) => ({
          ...msg,
          status: 'error',
          ...(msg.parts && { parts: finishOpenParts(msg.parts) }),
        }))
      } else {
        setMessages((prev) => prev.slice(0, -1))
      }
      showToast(message)
    }

    const touchConversation = () =>
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId
            ? { ...c, lastMessage: accumulated, updatedAt: new Date().toISOString() }
            : c
        )
      )

    stopCurrent.current = () => {
      if (!isCurrent()) return
      controller.abort()
      if (conversationId && messageId) api.cancelTurn(conversationId, messageId).catch(() => {})
      generation.current += 1
      stopCurrent.current = null
      updateLast((msg) => ({
        ...msg,
        status: 'interrupted',
        ...(msg.parts && { parts: finishOpenParts(msg.parts) }),
      }))
      touchConversation()
      setStoppable(false)
      setCurrentStep(null)
      setSending(false)
    }
    const callbacks: StreamCallbacks = {
      onAccepted: () => {
        accepted = true
      },
      onMeta: ({ conversationId: newId, title }) => {
        conversationId = newId
        setConversations((prev) =>
          withNamedConversation(
            { id: newId, title, lastMessage: '', updatedAt: new Date().toISOString(), outputMode },
            prev
          )
        )
        if (isCurrent()) setActiveId(newId)
      },
      onChunk: (chunk) => {
        accumulated += chunk
        appendChunk(chunk)
      },
      onMessageStart: (id) => {
        messageId = id
        if (isCurrent()) setStoppable(true)
      },
      onPart: (event) => {
        parts = applyPartEvent(parts, event)
        accumulated = textOf(parts)
        if (!isCurrent()) return
        const content = accumulated
        const snapshot = parts
        updateLast((msg) => ({ ...msg, parts: snapshot, content }))
      },
      onSuggestions: (items) => {
        if (!isCurrent()) return
        setMessages((prev) => {
          const msgs = [...prev]
          msgs[msgs.length - 1] = { ...msgs[msgs.length - 1], suggestions: items }
          return msgs
        })
      },
      onProgress: (step) => {
        if (isCurrent()) setCurrentStep(step)
      },
      onDone: () => {
        touchConversation()
        if (!isCurrent()) {
          if (activeIdRef.current === conversationId) {
            const generationAtRefetch = generation.current
            api
              .getMessages(conversationId)
              .then((msgs) => {
                if (generation.current === generationAtRefetch) setMessages(msgs)
              })
              .catch(() => {})
          }
          return
        }
        endTurn()
      },
      onError,
    }

    try {
      await (destination && action
        ? api.sendAction(
            destination,
            action,
            outputMode,
            callbacks,
            controller.signal,
            clientMessageId
          )
        : destination
          ? api.sendMessage(
              destination,
              text,
              outputMode,
              callbacks,
              controller.signal,
              clientMessageId
            )
          : api.createConversation(text, outputMode, callbacks, controller.signal, clientMessageId))
    } catch (e) {
      if (e instanceof MessageAlreadySentError) {
        showStoredTurn(e.conversationId)
        return
      }
      log.error('chat.send_failed', { error: e })
      if (accepted) onError('Failed to send message')
      else markNotSent()
    }
  }

  function retry(message: Message) {
    if (sending || !message.unsent) return
    const { action, conversationId, outputMode } = message.unsent
    setMessages((prev) => prev.filter((m) => m.id !== message.id))
    void send(message.content, outputMode, action, message.id, conversationId)
  }

  return { sending, currentStep, stoppable, send, retry, abandon, stop }
}
