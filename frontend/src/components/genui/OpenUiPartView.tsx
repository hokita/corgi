import { Suspense, lazy } from 'react'
import type { UiPart } from '../../types'
import MarkdownMessage from '../MarkdownMessage'
import { useGenuiActions } from './actionsContext'
import FallbackBoundary from './FallbackBoundary'
import { openUiLibraryEnabled } from './openuiFlag'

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
      <MarkdownMessage content={part.fallbackText} externalLinks explicitLinksOnly />
    </div>
  )
  const source = sourceOf(part)
  if (!enabled || !source) return fallback
  return (
    <FallbackBoundary fallback={fallback}>
      <Suspense fallback={null}>
        <OpenUiProgram
          source={source}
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
