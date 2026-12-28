import type { Conversation } from '../types'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faTrashCan } from '@fortawesome/free-solid-svg-icons'
import Button from './Button'

interface Props {
  conversation: Conversation
  selected: boolean
  onSelect: (id: string) => void
  onAskToDelete: (conversation: Conversation, trigger: HTMLButtonElement) => void
}

export default function ConversationRow({
  conversation,
  selected,
  onSelect,
  onAskToDelete,
}: Props) {
  return (
    <li
      data-testid={`conversation-row-${conversation.id}`}
      className={`group flex items-start gap-1 rounded-container py-1 pl-3 pr-1 ${selected ? 'bg-gray-100 font-semibold' : 'hover:bg-gray-100'}`}
    >
      <button
        type="button"
        onClick={() => onSelect(conversation.id)}
        aria-current={selected ? 'page' : undefined}
        className="flex-1 min-w-0 py-1.5 text-left text-sm text-gray-900 break-words bg-transparent border-none px-0 cursor-pointer rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {conversation.title}
      </button>
      <Button
        variant="icon"
        shape="round"
        onClick={(e) => onAskToDelete(conversation, e.currentTarget)}
        aria-label="Delete conversation"
        className={`w-8 h-8 shrink-0 ${selected ? '' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100'}`}
      >
        <FontAwesomeIcon icon={faTrashCan} />
      </Button>
    </li>
  )
}
