import {
  validateChart,
  validateDiagram,
  validateFlashcards,
  validateSequence,
  validateTable,
} from '../../catalog'
import type { Validation } from '../../catalog'
import catalogDocument from '../a2ui-agent-catalog.json'
import { CORGI_A2UI_COMPONENTS } from '../a2uiAgentCatalog'
import type { CorgiA2uiComponent } from '../a2uiAgentCatalog'
import { fillNulls } from '../jsonSchema'
import type { JsonSchema } from '../jsonSchema'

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

export function checkCorgiA2uiComponent(
  name: CorgiA2uiComponent,
  component: Json,
  prefix: string
): string[] {
  const checked = CORGI[name](corgiA2uiProps(name, component))
  return checked.ok ? [] : checked.errors.map((error) => `${prefix}: ${error}`)
}
