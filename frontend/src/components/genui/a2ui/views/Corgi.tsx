import { Suspense, lazy } from 'react'
import catalogDocument from '../../../../ui/a2ui-agent-catalog.json'
import {
  UI_COMPONENT_VERSION,
  validateDiagram,
  validateFlashcards,
  validateSequence,
} from '../../../../ui/catalog'
import type { CorgiBlockName, Validation } from '../../../../ui/catalog'
import { fillNulls } from '../../../../ui/jsonSchema'
import type { JsonSchema } from '../../../../ui/jsonSchema'
import type { UiPart } from '../../../../types'
import { isCorgiA2uiComponent } from '../catalog'
import type { CorgiA2uiComponent } from '../catalog'
import type { A2uiViewProps } from './context'
import CorgiFailure from '../../CorgiFailure'

const UiPartView = lazy(() => import('../../../ui/UiPartView'))

const DEGRADABLE: Record<CorgiBlockName, (value: unknown) => Validation<unknown>> = {
  Diagram: validateDiagram,
  Sequence: validateSequence,
  Flashcards: validateFlashcards,
}

const DEGRADABLE_NAMES: ReadonlySet<string> = new Set(Object.keys(DEGRADABLE))

function degradesAlone(name: string): name is CorgiBlockName {
  return DEGRADABLE_NAMES.has(name)
}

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
  if (degradesAlone(type) && !DEGRADABLE[type](part.props).ok) {
    return (
      <div data-a2ui={type} className="min-w-0">
        <CorgiFailure name={type} value={part.props} />
      </div>
    )
  }
  return (
    <div data-a2ui={type} className="min-w-0">
      <Suspense fallback={null}>
        <UiPartView part={part} />
      </Suspense>
    </div>
  )
}
