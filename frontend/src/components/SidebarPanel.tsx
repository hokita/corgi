import type { ReactNode } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faPenToSquare } from '@fortawesome/free-solid-svg-icons'
import Button from './Button'
import ConversationList from './ConversationList'
import type { ConversationListProps } from './ConversationList'
import SidebarFooter from './SidebarFooter'
import type { Account } from '../account'

export interface SidebarPanelProps extends ConversationListProps {
  account: Account
  onNewChat: () => void
  busy: boolean
}

export default function SidebarPanel({
  account,
  onNewChat,
  busy,
  close,
  ...listProps
}: SidebarPanelProps & { close?: ReactNode }) {
  return (
    <>
      <div className="flex items-center gap-1 h-14 pl-4 pr-3">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mr-auto bg-transparent border-none px-0 text-xl font-bold text-gray-900 cursor-pointer rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          corgi
        </button>
        <Button
          variant="icon"
          shape="round"
          onClick={onNewChat}
          disabled={busy}
          aria-label="New chat"
          className="w-9 h-9 text-xl"
        >
          <FontAwesomeIcon icon={faPenToSquare} />
        </Button>
        {close}
      </div>
      <ConversationList {...listProps} />
      <SidebarFooter account={account} />
    </>
  )
}
