import {
  validateChart,
  validateDiagram,
  validateFlashcards,
  validateSequence,
  validateTable,
} from '../../shared/catalog'
import type { Validation } from '../../shared/catalog'
import catalogDocument from '../../shared/a2ui-agent-catalog.json'
import { CORGI_A2UI_COMPONENTS } from '../a2uiAgentCatalog'
import type { CorgiA2uiComponent } from '../a2uiAgentCatalog'
import { fillNulls } from '../../shared/jsonSchema'
import type { JsonSchema } from '../../shared/jsonSchema'
import type { DecodeIssue } from '../types'

type Json = Record<string, unknown>

export const A2UI_ENVELOPE_KEYS: ReadonlySet<string> = new Set([
  'id',
  'component',
  '@accessibility',
  '@metadata',
  '@catalogId',
])

const components = (catalogDocument as unknown as { components: Record<string, JsonSchema> })
  .components

const CORGI: Record<CorgiA2uiComponent, (value: unknown) => Validation<unknown>> = {
  Table: validateTable,
  Chart: validateChart,
  Diagram: validateDiagram,
  Sequence: validateSequence,
  Flashcards: validateFlashcards,
}

const DEGRADABLE: ReadonlySet<string> = new Set(['Diagram', 'Sequence', 'Flashcards'])

export function degradesAlone(name: CorgiA2uiComponent): boolean {
  return DEGRADABLE.has(name)
}

export function isCorgiA2uiComponent(name: string): name is CorgiA2uiComponent {
  return (CORGI_A2UI_COMPONENTS as readonly string[]).includes(name)
}

export function corgiA2uiProps(name: CorgiA2uiComponent, component: Json): unknown {
  const props = Object.fromEntries(
    Object.entries(component).filter(
      ([key]) => !A2UI_ENVELOPE_KEYS.has(key) && !key.startsWith('@')
    )
  )
  return fillNulls(components[name], props)
}

export interface CorgiA2uiCheck {
  errors: string[]
  issues: DecodeIssue[]
}

export function checkCorgiA2uiComponent(
  name: CorgiA2uiComponent,
  component: Json,
  prefix: string
): CorgiA2uiCheck {
  const checked = CORGI[name](corgiA2uiProps(name, component))
  if (checked.ok) return { errors: [], issues: [] }
  return {
    errors: checked.errors.map((error) => `${prefix}: ${error}`),
    issues: checked.issues.map((issue) => ({ component: name, ...issue })),
  }
}
