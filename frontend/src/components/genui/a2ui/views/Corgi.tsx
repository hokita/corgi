import { Suspense, lazy } from 'react'
import catalogDocument from '../../../../ui/a2ui-agent-catalog.json'
import { UI_COMPONENT_VERSION } from '../../../../ui/catalog'
import { fillNulls } from '../../../../ui/jsonSchema'
import type { JsonSchema } from '../../../../ui/jsonSchema'
import type { UiPart } from '../../../../types'
import { isCorgiA2uiComponent } from '../catalog'
import type { CorgiA2uiComponent } from '../catalog'
import type { A2uiViewProps } from './context'

const UiPartView = lazy(() => import('../../../ui/UiPartView'))

const schemas = (catalogDocument as unknown as { components: Record<string, JsonSchema> })
  .components

const KINDS: Record<string, string> = {
  bar: 'bar_chart',
  line: 'line_chart',
  flowchart: 'flowchart',
  state: 'state_diagram',
}

function uiComponent(name: CorgiA2uiComponent, props: Record<string, unknown>): string | undefined {
  if (name === 'Table') return 'table'
  if (name === 'Sequence') return 'sequence_diagram'
  if (name === 'Flashcards') return 'flashcards'
  return typeof props.kind === 'string' ? KINDS[props.kind] : undefined
}

export default function CorgiCardView({ id, type, props }: A2uiViewProps) {
  if (!isCorgiA2uiComponent(type)) return null
  const component = uiComponent(type, props)
  if (!component) return null
  const part: UiPart = {
    id,
    index: 0,
    type: 'ui',
    component,
    version: UI_COMPONENT_VERSION,
    props: fillNulls(
      schemas[type],
      Object.fromEntries(Object.entries(props).filter(([key]) => !key.startsWith('@')))
    ),
    fallbackText: '',
  }
  return (
    <div data-a2ui={type} className="min-w-0">
      <Suspense fallback={null}>
        <UiPartView part={part} />
      </Suspense>
    </div>
  )
}
