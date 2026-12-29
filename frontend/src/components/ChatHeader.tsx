import type { ReactNode } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faBars, faPenToSquare } from '@fortawesome/free-solid-svg-icons'
import Button from './Button'

interface Props {
  title: string
  onOpenMenu: () => void
  onNewChat: () => void
  busy: boolean
  children?: ReactNode
}

export default function ChatHeader({ title, onOpenMenu, onNewChat, busy, children }: Props) {
  return (
    <header className="flex items-center gap-2 h-14 px-4 border-b border-gray-200 bg-white">
      <Button
        variant="icon"
        shape="round"
        onClick={onOpenMenu}
        aria-label="Open conversations"
        className="w-9 h-9 text-xl lg:hidden"
      >
        <FontAwesomeIcon icon={faBars} />
      </Button>
      <div className="flex-1 min-w-0">
        <p className="text-xl font-bold text-gray-900 lg:hidden">corgi</p>
        {title && (
          <h1
            title={title}
            className="hidden lg:block truncate text-base font-semibold text-gray-900"
          >
            {title}
          </h1>
        )}
      </div>
      {children}
      <Button
        variant="icon"
        shape="round"
        onClick={onNewChat}
        disabled={busy}
        aria-label="New chat"
        className="w-9 h-9 text-xl lg:hidden"
      >
        <FontAwesomeIcon icon={faPenToSquare} />
      </Button>
    </header>
  )
}
