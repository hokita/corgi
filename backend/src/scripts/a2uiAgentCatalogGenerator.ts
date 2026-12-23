import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { a2uiCatalog } from '../ui/formats/a2ui'
import {
  A2UI_BASIC_COMPONENTS,
  A2UI_CHECK_FUNCTIONS,
  A2UI_COMMON_TYPES_URL,
  CORGI_A2UI_AGENT_CATALOG_ID,
  CORGI_A2UI_COMPONENTS,
} from '../ui/formats/a2uiAgentCatalog'
import type { JsonSchema } from '../ui/formats/jsonSchema'

const CHECKABLE_REF = 'common_types.json#/$defs/Checkable'

const INSTRUCTIONS = [
  'For layout, use the Row and Column components to organize other components.',
  'To join text and data, use formatString with ${...} placeholders, for example formatString("Total: ${/budget/total}"); there is no + operator.',
].join('\n\n')

function basicCatalogDocument(): JsonSchema {
  const webCore = dirname(require.resolve('@a2ui/web_core'))
  const path = join(webCore, 'v1_0', 'schemas', 'catalogs', 'basic', 'catalog.json')
  return JSON.parse(readFileSync(path, 'utf8')) as JsonSchema
}

function withoutChecks(name: string, component: JsonSchema): JsonSchema {
  const parts = component.allOf as JsonSchema[] | undefined
  if (!parts) return component
  const rest = parts.filter((part) => part.$ref !== CHECKABLE_REF)
  if (rest.length !== 1) throw new Error(`${name}: expected one schema besides Checkable`)
  return { ...rest[0], type: 'object' }
}

function enumValues(schema: JsonSchema): unknown[] {
  if (Array.isArray(schema.enum)) return schema.enum
  const branches = (schema.anyOf as JsonSchema[] | undefined) ?? []
  return branches.flatMap((branch) => (Array.isArray(branch.enum) ? branch.enum : []))
}

function withChoices(schema: JsonSchema): JsonSchema {
  const values = enumValues(schema)
  if (values.length === 0) return schema
  const choices = `Must be one of: ${values.map((value) => `'${String(value)}'`).join(', ')}`
  const description = typeof schema.description === 'string' ? `${schema.description} ` : ''
  return { ...schema, description: `${description}${choices}` }
}

function withNestedChoices(schema: JsonSchema, depth: number): JsonSchema {
  const out: JsonSchema = {}
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'properties' && typeof value === 'object' && value !== null) {
      out.properties = Object.fromEntries(
        Object.entries(value as Record<string, JsonSchema>).map(([name, property]) => {
          const inner = withNestedChoices(property, depth + 1)
          return [name, depth > 0 ? withChoices(inner) : inner]
        })
      )
    } else if (key === 'items' && typeof value === 'object' && value !== null) {
      out.items = withNestedChoices(value as JsonSchema, depth)
    } else {
      out[key] = value
    }
  }
  return out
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
  const checks: readonly string[] = A2UI_CHECK_FUNCTIONS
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
        A2UI_BASIC_COMPONENTS.map((name) => [name, withoutChecks(name, basicComponents[name])])
      ),
      ...Object.fromEntries(
        CORGI_A2UI_COMPONENTS.map((name) => [name, withNestedChoices(corgiComponents[name], 0)])
      ),
    },
    functions: Object.fromEntries(
      Object.entries(basicFunctions).filter(([name]) => !checks.includes(name))
    ),
    $defs: { Weight: basicDefs.Weight },
  })
}

export function serializeA2uiAgentCatalog(catalog: JsonSchema): string {
  return JSON.stringify(catalog, null, 2) + '\n'
}
