import { useEffect, useRef } from 'react'
import type { KeyboardEvent } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faXmark } from '@fortawesome/free-solid-svg-icons'
import Button from './Button'
import SidebarPanel from './SidebarPanel'
import type { SidebarPanelProps } from './SidebarPanel'

export default function HistoryDrawer({
  onClose,
  ...panelProps
}: SidebarPanelProps & { onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeRef.current?.focus()
    function keepFocusInside(e: FocusEvent) {
      if (!dialogRef.current?.contains(e.target as Node)) closeRef.current?.focus()
    }
    document.addEventListener('focusin', keepFocusInside)
    return () => document.removeEventListener('focusin', keepFocusInside)
  }, [])

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') onClose()
  }

  return (
    <>
      <div
        data-testid="drawer-scrim"
        onClick={onClose}
        className="fixed inset-0 z-10 bg-black/40 lg:hidden"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Conversations"
        onKeyDown={handleKeyDown}
        className="fixed inset-y-0 left-0 z-11 flex flex-col w-68 bg-gray-50 shadow-lg lg:hidden"
      >
        <SidebarPanel
          {...panelProps}
          close={
            <Button
              ref={closeRef}
              variant="icon"
              shape="round"
              onClick={onClose}
              aria-label="Close conversations"
              className="w-9 h-9 text-xl"
            >
              <FontAwesomeIcon icon={faXmark} />
            </Button>
          }
        />
      </div>
    </>
  )
}
