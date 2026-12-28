import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Conversation } from '../types'
import type { ConversationListStatus } from '../hooks/useConversationList'
import { groupByDay } from '../conversationGroups'
import ConfirmDialog from './ConfirmDialog'
import HistoryListState from './HistoryListState'
import ConversationRow from './ConversationRow'

export interface ConversationListProps {
  conversations: Conversation[]
  status: ConversationListStatus
  onRetry: () => void
  activeId: string | null
  onSelect: (id: string) => void
  onDelete: (id: string) => void
}

function DayGroup({ label, children }: { label: string; children: ReactNode }) {
  const headingId = useId()
  return (
    <section className="mt-4 first:mt-2">
      <h2 id={headingId} className="px-3 pb-1 text-sm font-normal text-gray-600">
        {label}
      </h2>
      <ul aria-labelledby={headingId} className="m-0 p-0 list-none">
        {children}
      </ul>
    </section>
  )
}

export default function ConversationList({
  conversations,
  status,
  onRetry,
  activeId,
  onSelect,
  onDelete,
}: ConversationListProps) {
  const [pendingDelete, setPendingDelete] = useState<Conversation | null>(null)
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null)
  const focusAfterCloseRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (pendingDelete) return
    focusAfterCloseRef.current?.focus()
    focusAfterCloseRef.current = null
  }, [pendingDelete])

  function askToDelete(conversation: Conversation, trigger: HTMLButtonElement) {
    deleteTriggerRef.current = trigger
    setPendingDelete(conversation)
  }

  function cancelDelete() {
    focusAfterCloseRef.current = deleteTriggerRef.current
    setPendingDelete(null)
  }

  function confirmDelete(id: string) {
    setPendingDelete(null)
    onDelete(id)
  }

  return (
    <div className="flex-1 overflow-y-auto px-3">
      <HistoryListState status={status} isEmpty={conversations.length === 0} onRetry={onRetry} />
      {groupByDay(conversations, new Date()).map((group) => (
        <DayGroup key={group.label} label={group.label}>
          {group.items.map((c) => (
            <ConversationRow
              key={c.id}
              conversation={c}
              selected={c.id === activeId}
              onSelect={onSelect}
              onAskToDelete={askToDelete}
            />
          ))}
        </DayGroup>
      ))}
      {pendingDelete && (
        <ConfirmDialog
          title="Delete this chat?"
          message={`"${pendingDelete.title}" will be deleted. This cannot be undone.`}
          confirmLabel="Delete"
          onConfirm={() => confirmDelete(pendingDelete.id)}
          onCancel={cancelDelete}
        />
      )}
    </div>
  )
}
