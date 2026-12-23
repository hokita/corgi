import { Suspense, lazy } from 'react'
import type { UiPart } from '../../types'
import { UI_COMPONENT_VERSION } from '../../ui/catalog'
import MarkdownMessage from '../MarkdownMessage'
import { useGenuiActions } from './actionsContext'
import FallbackBoundary from './FallbackBoundary'
import { openUiLibraryEnabled } from './openuiActions'

const OpenUiProgram = lazy(() => import('./openui/OpenUiProgram'))

interface Props {
  part: UiPart
  messageId: string
  enabled?: boolean
}

function sourceOf(part: UiPart): string | undefined {
  const source = (part.props as { source?: unknown } | null)?.source
  return typeof source === 'string' && source.trim() ? source : undefined
}

export default function OpenUiPartView({
  part,
  messageId,
  enabled = openUiLibraryEnabled(),
}: Props) {
  const actions = useGenuiActions()
  const fallback = (
    <div data-testid="ui-fallback" className="max-w-full">
      <MarkdownMessage content={part.fallbackText} externalLinks />
    </div>
  )
  const source = sourceOf(part)
  if (!enabled || !source || part.version !== UI_COMPONENT_VERSION) return fallback
  return (
    <FallbackBoundary fallback={fallback}>
      <Suspense fallback={null}>
        <OpenUiProgram
          source={source}
          interactive={actions.interactive(messageId)}
          onAction={actions.sendAction}
          fallback={fallback}
        />
      </Suspense>
    </FallbackBoundary>
  )
}
