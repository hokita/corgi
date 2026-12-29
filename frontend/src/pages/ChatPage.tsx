import { useState, useEffect, useCallback, useRef } from 'react'
import type { Account } from '../account'
import { api } from '../api'
import type { Message } from '../types'
import MessageList from '../components/MessageList'
import MessageInput from '../components/MessageInput'
import HistoryDrawer from '../components/HistoryDrawer'
import Sidebar from '../components/Sidebar'
import ChatHeader from '../components/ChatHeader'
import { EmptyChatHeading, EmptyChatStarters } from '../components/EmptyChat'
import OutputModePicker from '../components/OutputModePicker'
import GenuiActionsProvider from '../components/genui/GenuiActionsProvider'
import { formatActionMessage } from '@shared-ui/actions'
import type { UiAction } from '@shared-ui/actions'
import { availableOutputModes, resolveOutputMode } from '../outputMode'
import type { OutputMode } from '../outputMode'
import { useToast } from '../hooks/useToast'
import { useConversationList } from '../hooks/useConversationList'
import {
  hasPendingMessage,
  markUnanswered,
  mergePending,
  setLoadFailed,
  unsentTurn,
} from '../unsentMessages'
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

interface Props {
  user: Account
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
  const messagesRef = useRef(messages)
  useEffect(() => {
    messagesRef.current = messages
  }, [messages])
  const [updateSource] = useState(serviceWorkerUpdateSource)
  const { updateReady, reloadNow } = useAppUpdate({
    source: updateSource,
    isBusy: () =>
      sendingRef.current ||
      draftRef.current.trim() !== '' ||
      hasPendingMessage(messagesRef.current),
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
    if (activeId !== null && historyMissingFor === activeId) {
      const turn = unsentTurn(text, activeId, outputMode)
      setMessages((prev) => [...prev, turn])
      void handleRetry(turn)
      return
    }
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

  const activeTitle = conversations.find((c) => c.id === activeId)?.title ?? ''
  const conversationListProps = {
    conversations,
    status: historyStatus,
    onRetry: retryHistory,
    activeId,
    onSelect: loadConversation,
    onDelete: handleDelete,
    account: user,
    onNewChat: handleNewChat,
    busy: sending,
  }

  const emptyChat = messages.length === 0 && !sending
  return (
    <AppUpdateContext.Provider value={reloadNow}>
      <div className="flex h-dvh">
        <Sidebar {...conversationListProps} />
        <div className="flex-1 min-w-0 flex flex-col relative">
          <ChatHeader
            title={activeTitle}
            onOpenMenu={() => setDrawerOpen(true)}
            onNewChat={handleNewChat}
            busy={sending}
          >
            <OutputModePicker
              value={outputMode}
              modes={outputModes}
              onChange={setChosenMode}
              disabled={sending}
            />
          </ChatHeader>
          <div className="flex-1 min-h-0 flex flex-col">
            {emptyChat ? (
              <EmptyChatHeading />
            ) : (
              <GenuiActionsProvider messages={messages} busy={sending} sendAction={handleAction}>
                <MessageList
                  title={activeTitle}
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
            {emptyChat && <EmptyChatStarters onStarter={handleSend} disabled={sending} />}
          </div>
        </div>

        {drawerOpen && (
          <HistoryDrawer {...conversationListProps} onClose={() => setDrawerOpen(false)} />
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
