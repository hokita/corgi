import { useState, useEffect, useCallback, useRef } from 'react'
import type { User } from 'firebase/auth'
import { api } from '../api'
import type { Message } from '../types'
import MessageList from '../components/MessageList'
import MessageInput from '../components/MessageInput'
import HistoryDrawer from '../components/HistoryDrawer'
import UserMenu from '../components/UserMenu'
import Button from '../components/Button'
import MorningBriefingButton from '../components/MorningBriefingButton'
import ClaudeCodeNewsButton from '../components/ClaudeCodeNewsButton'
import OutputModePicker from '../components/OutputModePicker'
import GenuiActionsProvider from '../components/genui/GenuiActionsProvider'
import { formatActionMessage } from '@shared-ui/actions'
import type { UiAction } from '@shared-ui/actions'
import { availableOutputModes, resolveOutputMode } from '../outputMode'
import type { OutputMode } from '../outputMode'
import { useToast } from '../hooks/useToast'
import { useConversationList } from '../hooks/useConversationList'
import { markUnanswered, mergePending, setLoadFailed } from '../unsentMessages'
import { useChatStream } from '../hooks/useChatStream'
import { useAppUpdate } from '../update/useAppUpdate'
import { serviceWorkerUpdateSource } from '../update/swClient'
import {
  saveDraft,
  saveOpenConversation,
  readDraft,
  readOpenConversation,
  clearDraft,
  clearOpenConversation,
} from '../update/reloadState'
import UpdateBar from '../update/UpdateBar'
import { AppUpdateContext } from '../update/AppUpdateContext'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faBars, faPenToSquare } from '@fortawesome/free-solid-svg-icons'

interface Props {
  user: User
}

type HistoryLoad = 'loaded' | 'failed' | 'superseded'

const OFFER_LOAD_AGAIN: Record<HistoryLoad, boolean> = {
  loaded: false,
  failed: true,
  superseded: true,
}

function dropAll(): Message[] {
  return []
}

function keepPending(local: Message[]): Message[] {
  return mergePending([], local)
}

function replaceAll(stored: Message[]): Message[] {
  return stored
}

export default function ChatPage({ user }: Props) {
  const {
    conversations,
    setConversations,
    status: historyStatus,
    retry: retryHistory,
  } = useConversationList()
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [chosenMode, setChosenMode] = useState<OutputMode | null>(null)
  const [historyMissingFor, setHistoryMissingFor] = useState<string | null>(null)
  const outputModes = availableOutputModes()
  const outputMode =
    chosenMode ??
    resolveOutputMode(conversations.find((c) => c.id === activeId)?.outputMode, outputModes)
  const { toast, showToast } = useToast()
  const {
    sending,
    currentStep,
    stoppable,
    send: startSend,
    retry: retrySend,
    abandon: abandonStream,
    stop: stopStream,
  } = useChatStream({
    activeId,
    setActiveId,
    setMessages,
    setConversations,
    showToast,
    onAlreadySent: showStoredConversation,
  })

  const [initialDraft] = useState(readDraft)
  const [conversationToReopen] = useState(readOpenConversation)
  useEffect(() => {
    clearDraft()
    clearOpenConversation()
  }, [])
  const activeIdRef = useRef(activeId)
  useEffect(() => {
    activeIdRef.current = activeId
  }, [activeId])
  const draftRef = useRef(initialDraft)
  const sendingRef = useRef(sending)
  useEffect(() => {
    sendingRef.current = sending
  }, [sending])
  const [updateSource] = useState(serviceWorkerUpdateSource)
  const { updateReady, reloadNow } = useAppUpdate({
    source: updateSource,
    isBusy: () => sendingRef.current || draftRef.current.trim() !== '',
    beforeReload: () => {
      saveDraft(draftRef.current)
      saveOpenConversation(activeIdRef.current)
    },
  })

  const historyLoad = useRef(0)
  function invalidateHistoryLoads() {
    historyLoad.current += 1
  }

  function handleSend(text: string) {
    invalidateHistoryLoads()
    void startSend(text, outputMode)
  }

  async function handleRetry(message: Message) {
    invalidateHistoryLoads()
    if (!message.unsent) return
    const destination = message.unsent.conversationId
    if (destination === null && activeId !== null) clearActiveChat(keepPending)
    const needsHistory =
      destination !== null && (destination !== activeId || historyMissingFor === destination)
    if (needsHistory) {
      const result = await loadConversation(destination, mergePending)
      if (result !== 'loaded') return
    }
    retrySend(message)
  }

  function handleLoadAgain(message: Message) {
    if (!message.pendingReconcile) return
    setMessages((prev) => setLoadFailed(prev, message.id, false))
    void showStoredConversation(message.pendingReconcile.conversationId, message.id)
  }

  function handleAskAgain(message: Message) {
    invalidateHistoryLoads()
    setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, unanswered: false } : m)))
    void startSend(message.content, outputMode)
  }

  function handleAction(action: UiAction) {
    invalidateHistoryLoads()
    void startSend(formatActionMessage(action), outputMode, action)
  }

  const loadConversation = useCallback(
    async (
      id: string,
      combine: (stored: Message[], local: Message[]) => Message[] = replaceAll
    ): Promise<HistoryLoad> => {
      const ticket = ++historyLoad.current
      abandonStream()
      setActiveId(id)
      setHistoryMissingFor(id)
      setChosenMode(null)
      setDrawerOpen(false)
      try {
        const msgs = await api.getMessages(id)
        if (ticket !== historyLoad.current) return 'superseded'
        setMessages((local) => combine(msgs, local))
        setHistoryMissingFor(null)
        return 'loaded'
      } catch {
        if (ticket !== historyLoad.current) return 'superseded'
        setMessages((local) => combine([], local))
        showToast('Failed to load messages')
        return 'failed'
      }
    },
    [showToast, abandonStream]
  )

  async function showStoredConversation(conversationId: string, clientMessageId: string) {
    retryHistory()
    const result = await loadConversation(conversationId, (stored, local) =>
      mergePending(markUnanswered(stored, clientMessageId), local)
    )
    if (OFFER_LOAD_AGAIN[result]) setMessages((prev) => setLoadFailed(prev, clientMessageId, true))
  }

  const reopened = useRef(false)
  useEffect(() => {
    if (reopened.current || !conversationToReopen) return
    reopened.current = true
    void loadConversation(conversationToReopen)
  }, [conversationToReopen, loadConversation])

  function clearActiveChat(keep: (local: Message[]) => Message[] = dropAll) {
    invalidateHistoryLoads()
    abandonStream()
    setActiveId(null)
    setHistoryMissingFor(null)
    setChosenMode(null)
    setMessages(keep)
  }

  async function handleDelete(id: string) {
    try {
      await api.deleteConversation(id)
      setConversations((prev) => prev.filter((c) => c.id !== id))
      if (activeId === id) clearActiveChat()
    } catch {
      showToast('Failed to delete conversation')
    }
  }

  function handleNewChat() {
    clearActiveChat()
    setDrawerOpen(false)
  }

  return (
    <AppUpdateContext.Provider value={reloadNow}>
      <div className="flex flex-col h-dvh max-w-[600px] mx-auto relative">
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 bg-white">
          <Button
            variant="icon"
            shape="round"
            onClick={() => setDrawerOpen(true)}
            className="w-9 h-9 text-xl"
            aria-label="Toggle menu"
          >
            <FontAwesomeIcon icon={faBars} />
          </Button>
          <div className="flex flex-col items-center">
            <button
              onClick={() => window.location.reload()}
              className="font-bold bg-transparent border-none cursor-pointer p-0 text-base"
            >
              corgi
            </button>
            <OutputModePicker
              value={outputMode}
              modes={outputModes}
              onChange={setChosenMode}
              disabled={sending}
            />
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="icon"
              shape="round"
              onClick={handleNewChat}
              disabled={sending}
              className="w-9 h-9 text-xl"
              aria-label="New chat"
            >
              <FontAwesomeIcon icon={faPenToSquare} />
            </Button>
            <UserMenu user={user} />
          </div>
        </div>

        {messages.length === 0 && !sending ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 text-gray-400">
            Start a conversation
            <div className="flex gap-2">
              <MorningBriefingButton onSend={handleSend} disabled={sending} />
              <ClaudeCodeNewsButton onSend={handleSend} disabled={sending} />
            </div>
          </div>
        ) : (
          <GenuiActionsProvider messages={messages} busy={sending} sendAction={handleAction}>
            <MessageList
              messages={messages}
              onSuggestionClick={handleSend}
              onRetry={handleRetry}
              onAskAgain={handleAskAgain}
              onLoadAgain={handleLoadAgain}
              currentStep={currentStep}
              streaming={sending}
              conversationId={activeId}
            />
          </GenuiActionsProvider>
        )}

        {updateReady && <UpdateBar onReload={reloadNow} />}

        <MessageInput
          initialText={initialDraft}
          onDraftChange={(text) => {
            draftRef.current = text
          }}
          onSend={handleSend}
          disabled={sending}
          stoppable={stoppable}
          onStop={stopStream}
        />

        {drawerOpen && (
          <HistoryDrawer
            conversations={conversations}
            status={historyStatus}
            onRetry={retryHistory}
            activeId={activeId}
            onSelect={loadConversation}
            onDelete={handleDelete}
            onNewChat={handleNewChat}
            onClose={() => setDrawerOpen(false)}
          />
        )}

        {toast !== null && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-red-600 text-white px-4 py-2 rounded-control shadow-lg z-50 text-sm whitespace-nowrap">
            {toast}
          </div>
        )}
      </div>
    </AppUpdateContext.Provider>
  )
}
