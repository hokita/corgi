import { useEffect, useId, useRef } from 'react'
import type { KeyboardEvent } from 'react'

interface Props {
  title: string
  message: string
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
}

export default function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: Props) {
  const titleId = useId()
  const messageId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    cancelRef.current?.focus()
    function keepFocusInside(e: FocusEvent) {
      if (!dialogRef.current?.contains(e.target as Node)) cancelRef.current?.focus()
    }
    document.addEventListener('focusin', keepFocusInside)
    return () => document.removeEventListener('focusin', keepFocusInside)
  }, [])

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onCancel()
      return
    }
    if (e.key !== 'Tab') return
    e.preventDefault()
    const next =
      document.activeElement === cancelRef.current ? confirmRef.current : cancelRef.current
    next?.focus()
  }

  return (
    <div
      data-testid="confirm-dialog-backdrop"
      onClick={onCancel}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4"
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={messageId}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full max-w-[340px] rounded-container bg-white p-5 shadow-lg"
      >
        <h2 id={titleId} className="text-base font-bold text-gray-900">
          {title}
        </h2>
        <p id={messageId} className="mt-2 break-words text-sm text-gray-600">
          {message}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="min-h-11 rounded-control border border-gray-300 bg-white px-4 text-base text-gray-800 cursor-pointer hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={onConfirm}
            className="min-h-11 rounded-control border-none bg-red-600 px-4 text-base font-medium text-white cursor-pointer hover:bg-red-700 active:bg-red-800"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
