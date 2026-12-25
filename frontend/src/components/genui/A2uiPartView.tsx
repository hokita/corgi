import { Suspense, lazy } from 'react'
import type { UiPart } from '../../types'
import MarkdownMessage from '../MarkdownMessage'
import { a2uiCatalogEnabled } from './a2uiFlag'
import { useGenuiActions } from './actionsContext'
import FallbackBoundary from './FallbackBoundary'

const A2uiSurfaceView = lazy(() => import('./a2ui/A2uiSurfaceView'))

interface Props {
  part: UiPart
  messageId: string
  enabled?: boolean
}

function messagesOf(part: UiPart): unknown[] | undefined {
  const messages = (part.props as { messages?: unknown } | null)?.messages
  return Array.isArray(messages) && messages.length > 0 ? messages : undefined
}

export default function A2uiPartView({ part, messageId, enabled = a2uiCatalogEnabled() }: Props) {
  const actions = useGenuiActions()
  const fallback = (
    <div data-testid="ui-fallback" className="max-w-full">
      <MarkdownMessage content={part.fallbackText} externalLinks explicitLinksOnly />
    </div>
  )
  const messages = messagesOf(part)
  if (!enabled || !messages) return fallback
  return (
    <FallbackBoundary fallback={fallback}>
      <Suspense fallback={null}>
        <A2uiSurfaceView
          messages={messages}
          version={part.version}
          interactive={actions.interactive(messageId)}
          answered={actions.answered(messageId)}
          onAction={actions.sendAction}
          fallback={fallback}
        />
      </Suspense>
    </FallbackBoundary>
  )
}
