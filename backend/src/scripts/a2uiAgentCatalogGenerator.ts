import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { a2uiCatalog } from '../ui/formats/a2ui'
import {
  A2UI_BASIC_COMPONENTS,
  A2UI_COMMON_TYPES_URL,
  CORGI_A2UI_AGENT_CATALOG_ID,
  CORGI_A2UI_COMPONENTS,
} from '../ui/formats/a2uiAgentCatalog'
import type { JsonSchema } from '../ui/shared/jsonSchema'
import { withNestedChoices } from '../ui/formats/a2ui/nestedChoices'
import { withoutCheckFunctions, withoutCheckable } from '../ui/formats/a2ui/withoutChecks'
import { formatJson } from './formatJson'

const INSTRUCTIONS = [
  'For layout, use the Row and Column components to organize other components.',
  'To join text and data, use formatString with ${...} placeholders, for example formatString("Total: ${/budget/total}"); there is no + operator.',
].join('\n\n')

function basicCatalogDocument(): JsonSchema {
  const webCore = dirname(require.resolve('@a2ui/web_core'))
  const path = join(webCore, 'v1_0', 'schemas', 'catalogs', 'basic', 'catalog.json')
  return JSON.parse(readFileSync(path, 'utf8')) as JsonSchema
}

function absoluteRefs(value: JsonSchema): JsonSchema {
  return JSON.parse(
    JSON.stringify(value).split('"common_types.json#').join(`"${A2UI_COMMON_TYPES_URL}#`)
  ) as JsonSchema
}

export function generateA2uiAgentCatalog(): JsonSchema {
  const basic = basicCatalogDocument()
  const basicComponents = basic.components as Record<string, JsonSchema>
  const basicFunctions = basic.functions as Record<string, JsonSchema>
  const basicDefs = basic.$defs as Record<string, JsonSchema>
  const corgiComponents = a2uiCatalog(['table', 'chart', 'diagram', 'sequence', 'flashcards'])
    .components as Record<string, JsonSchema>
  return absoluteRefs({
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: CORGI_A2UI_AGENT_CATALOG_ID,
    protocolVersion: '1.0',
    title: 'Corgi chat catalog',
    description:
      'The A2UI 1.0 basic components corgi shows in chat (no images, media, modals or form checks), plus corgi tables, charts, diagrams, sequence diagrams and flashcards.',
    catalogId: CORGI_A2UI_AGENT_CATALOG_ID,
    instructions: INSTRUCTIONS,
    components: {
      ...Object.fromEntries(
        A2UI_BASIC_COMPONENTS.map((name) => [name, withoutCheckable(name, basicComponents[name])])
      ),
      ...Object.fromEntries(
        CORGI_A2UI_COMPONENTS.map((name) => [name, withNestedChoices(corgiComponents[name])])
      ),
    },
    functions: withoutCheckFunctions(basicFunctions),
    $defs: { Weight: basicDefs.Weight },
  })
}

export const A2UI_AGENT_CATALOG_PATH = join(
  __dirname,
  '..',
  'ui',
  'shared',
  'a2ui-agent-catalog.json'
)

export function serializeA2uiAgentCatalog(catalog: JsonSchema): Promise<string> {
  return formatJson(catalog, A2UI_AGENT_CATALOG_PATH)
}
