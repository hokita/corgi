import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Renderer } from '@openuidev/react-lang'
import type { ActionEvent, ElementNode, OpenUIError, ParseResult } from '@openuidev/react-lang'
import '@openuidev/react-ui/components.css'
import './theme.css'
import '../../ui/tableCells.css'
import type { UiAction } from '@shared-ui/actions'
import { UI_COMPONENT_VERSION } from '@shared-ui/catalog'
import { hasControls, intentOf } from '../openuiActions'
import { openUiLibrary } from './library'

interface Props {
  source: string
  version: number
  interactive: boolean
  answered: boolean
  onAction(action: UiAction): void
  fallback: ReactNode
}

export default function OpenUiProgram({
  source,
  version,
  interactive,
  answered,
  onAction,
  fallback,
}: Props) {
  const [invalid, setInvalid] = useState(false)
  const program = useRef<ElementNode | null>(null)
  const [controls, setControls] = useState(false)
  if (invalid || version !== UI_COMPONENT_VERSION) return fallback
  const handle = (event: ActionEvent) => {
    if (!interactive) return
    const intent = intentOf(event, program.current)
    if (intent?.kind === 'message') onAction(intent.action)
    if (intent?.kind === 'link') window.open(intent.url, '_blank', 'noopener,noreferrer')
  }
  const report = (errors: OpenUIError[]) => {
    if (errors.some((error) => error.severity !== 'warning')) setInvalid(true)
  }
  return (
    <>
      <div
        data-testid="openui-program"
        className="corgi-openui w-full min-w-0 max-w-full rounded-container border border-gray-200 bg-white px-3 py-2"
      >
        <Renderer
          library={openUiLibrary}
          response={source}
          isStreaming={!interactive}
          onAction={handle}
          onError={report}
          onParseResult={(result: ParseResult | null) => {
            program.current = result?.root ?? null
            setControls(hasControls(program.current))
          }}
        />
      </div>
      {answered && controls && (
        <p data-testid="genui-answered" className="px-1 pt-1 text-xs text-gray-500">
          Answered
        </p>
      )}
    </>
  )
}
