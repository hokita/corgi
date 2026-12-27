import { useEffect, useRef, useState } from 'react'
import { OUTPUT_MODE_DESCRIPTION, OUTPUT_MODE_LABEL } from '../outputMode'
import type { OutputMode } from '../outputMode'

interface Props {
  value: OutputMode
  modes: OutputMode[]
  onChange: (mode: OutputMode) => void
  disabled?: boolean
}

export default function OutputModePicker({ value, modes, onChange, disabled = false }: Props) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function handleMouseDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false)
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  if (modes.length < 2) return null

  return (
    <div ref={containerRef} className="relative flex flex-col items-center">
      <button
        type="button"
        aria-label={`Output mode: ${OUTPUT_MODE_LABEL[value]}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className="mt-0.5 text-[11px] leading-none px-2 py-[3px] rounded-full border border-gray-300 bg-gray-50 text-gray-700 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {OUTPUT_MODE_LABEL[value]} ▾
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Output mode"
          className="absolute top-full mt-1.5 left-1/2 -translate-x-1/2 w-[260px] bg-white border border-gray-200 rounded-container shadow-lg p-1.5 z-50 text-left"
        >
          <div className="text-[11px] text-gray-500 px-2.5 pt-1.5 pb-1">
            Output mode for this chat
          </div>
          <div role="radiogroup">
            {modes.map((mode) => {
              const checked = mode === value
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  onClick={() => {
                    onChange(mode)
                    setOpen(false)
                  }}
                  className={`w-full flex gap-2 items-start px-2.5 py-2 rounded-control text-left cursor-pointer ${checked ? 'bg-accent-soft' : 'hover:bg-gray-50'}`}
                >
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 w-3.5 h-3.5 shrink-0 rounded-full border-2 shadow-[inset_0_0_0_2px_#fff] ${checked ? 'border-accent bg-accent' : 'border-gray-400 bg-white'}`}
                  />
                  <span>
                    <span className="block text-[13px] text-gray-900 font-medium">
                      {OUTPUT_MODE_LABEL[mode]}
                    </span>
                    <span className="block text-[11px] text-gray-500">
                      {OUTPUT_MODE_DESCRIPTION[mode]}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
          <div className="text-[11px] text-gray-400 px-2.5 pt-1.5 pb-1 border-t border-gray-100 mt-1">
            Applies to your next message. Earlier answers keep how they were made.
          </div>
        </div>
      )}
    </div>
  )
}
