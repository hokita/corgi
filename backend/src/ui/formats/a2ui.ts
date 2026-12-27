import { z } from 'zod'
import type { UiComponent } from '../../providers/AIProvider'
import { componentGuides } from '../../core/renderTools'
import type { ComponentGuide } from '../../core/renderTools'
import { MAX_BLOCK_BYTES } from '../../core/blockExtractor'
import { MAX_UI_PARTS } from '../../core/limits'
import { MAX_REPORTED_ERRORS } from '../shared/catalog'
import { fillNulls, optionalNullables } from '../shared/jsonSchema'
import type { JsonSchema } from '../shared/jsonSchema'
import { blockGuidance } from './guidance'
import type { Decoded, DecodeErrorCode, DecodedItem, OutputFormat } from './types'

export const CORGI_A2UI_CATALOG_ID = 'https://corgi-8732c.web.app/a2ui/catalog/v1.json'
const MAX_A2UI_MESSAGES = 8
const MAX_A2UI_COMPONENTS = 32
export const MAX_A2UI_DEPTH = 24

const VERSION = '1.0'
const ROOT_ID = 'root'
const ROOT_COMPONENT = 'Column'
const SURFACE_ID = 'answer'

const COMPONENT_NAME: Record<UiComponent, string> = {
  table: 'Table',
  chart: 'Chart',
  diagram: 'Diagram',
  sequence: 'Sequence',
  flashcards: 'Flashcards',
}

const ALL_COMPONENTS = Object.keys(COMPONENT_NAME) as UiComponent[]

const UNSUPPORTED_MESSAGES = [
  'updateDataModel',
  'deleteSurface',
  'callRendererFunction',
  'agentFunctionResponse',
] as const

const envelopeComponent = z.looseObject({ id: z.string(), component: z.string() })

function message<K extends string, S extends z.ZodType>(kind: K, body: S) {
  return z.strictObject({ version: z.literal(VERSION), [kind]: body } as {
    version: z.ZodLiteral<typeof VERSION>
  } & Record<K, S>)
}

const a2uiMessage = z.union([
  message(
    'createSurface',
    z.looseObject({
      surfaceId: z.string(),
      catalogId: z.string().optional(),
      components: z.array(envelopeComponent).min(1).optional(),
    })
  ),
  message(
    'updateComponents',
    z.looseObject({ surfaceId: z.string(), components: z.array(envelopeComponent).min(1) })
  ),
  ...UNSUPPORTED_MESSAGES.map((kind) => message(kind, z.looseObject({}))),
])

export const a2uiEnvelope = z.array(a2uiMessage)

type EnvelopeComponent = z.infer<typeof envelopeComponent>

const COMMON_TYPES = 'https://a2ui.org/specification/v1_0/common_types.json'

const ENVELOPE_PROPERTIES: Record<string, JsonSchema> = {
  id: { $ref: `${COMMON_TYPES}#/$defs/ComponentId` },
  '@catalogId': { type: 'string' },
  '@accessibility': { $ref: `${COMMON_TYPES}#/$defs/AccessibilityAttributes` },
  '@metadata': {
    type: 'object',
    properties: { extensions: { $ref: `${COMMON_TYPES}#/$defs/Extensions` } },
    additionalProperties: false,
  },
}

const ENVELOPE_KEYS = new Set(['component', ...Object.keys(ENVELOPE_PROPERTIES)])

const COLUMN_DEFINITION = {
  type: 'object',
  description: 'The root container. Lists the ids of the components to show, top to bottom.',
  allowedParents: ['Surface'],
  properties: {
    ...ENVELOPE_PROPERTIES,
    component: { const: ROOT_COMPONENT },
    children: {
      type: 'array',
      items: { type: 'string' },
      minItems: 1,
      maxItems: MAX_UI_PARTS,
      uniqueItems: true,
    },
  },
  required: ['id', 'component', 'children'],
  additionalProperties: false,
}

function componentDefinition(guide: ComponentGuide): JsonSchema {
  const relaxed = optionalNullables(guide.schema)
  return {
    ...relaxed,
    description: blockGuidance(guide.guidance),
    properties: {
      ...ENVELOPE_PROPERTIES,
      component: { const: COMPONENT_NAME[guide.component] },
      ...(relaxed.properties as JsonSchema),
    },
    required: ['id', 'component', ...((relaxed.required ?? []) as string[])],
  }
}

export function a2uiCatalog(components: UiComponent[]): JsonSchema {
  const guides = componentGuides(components)
  const names = [ROOT_COMPONENT, ...guides.map((guide) => COMPONENT_NAME[guide.component])]
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: CORGI_A2UI_CATALOG_ID,
    protocolVersion: VERSION,
    title: 'Corgi catalog',
    description: 'Display components that corgi renders inside a chat answer.',
    catalogId: CORGI_A2UI_CATALOG_ID,
    components: {
      [ROOT_COMPONENT]: COLUMN_DEFINITION,
      ...Object.fromEntries(
        guides.map((guide) => [COMPONENT_NAME[guide.component], componentDefinition(guide)])
      ),
    },
    $defs: {
      anyComponent: { oneOf: names.map((name) => ({ $ref: `#/components/${name}` })) },
      anyFunction: { not: {} },
    },
  }
}

const TABLE_EXAMPLE = {
  id: 'rent',
  component: 'Table',
  title: 'Rent',
  columns: [{ label: 'City' }, { label: 'Rent (JPY)', format: 'currency' }],
  rows: [{ cells: ['Tokyo', 152000] }, { cells: ['Osaka', 98000] }],
}

function example(components: UiComponent[]): string {
  const child = components.includes('table')
    ? TABLE_EXAMPLE
    : { id: 'item', component: COMPONENT_NAME[components[0]] }
  return JSON.stringify([
    {
      version: VERSION,
      createSurface: { surfaceId: SURFACE_ID, catalogId: CORGI_A2UI_CATALOG_ID },
    },
    {
      version: VERSION,
      updateComponents: {
        surfaceId: SURFACE_ID,
        components: [{ id: ROOT_ID, component: ROOT_COMPONENT, children: [child.id] }, child],
      },
    },
  ])
}

function prompt(components: UiComponent[]): string {
  const catalog = a2uiCatalog(components)
  return [
    '# Showing tables, charts and diagrams (A2UI 1.0)',
    '',
    'You have no render tools. To show one of the catalog components below, write ONE fenced block in your reply, tagged a2ui, holding a JSON array of A2UI 1.0 messages:',
    '',
    '```a2ui',
    example(components),
    '```',
    '',
    'Rules:',
    '1. Write a short sentence before the block and, if useful, one or two after it. Text outside the block is shown as chat. Never put prose inside the block.',
    `2. The array has exactly two messages, in this order: createSurface (surfaceId "${SURFACE_ID}", catalogId "${CORGI_A2UI_CATALOG_ID}"), then updateComponents for the same surfaceId. Every message has "version": "${VERSION}".`,
    `3. updateComponents.components is a flat list. The component with id "${ROOT_ID}" is a ${ROOT_COMPONENT} whose children are the ids of the components to show, in order (at most ${MAX_UI_PARTS}). Ids use letters, digits and _.`,
    '4. Each other component has "id", "component" (its catalog name) and its properties directly on the same object, as in the catalog below.',
    '5. Use literal values only: no data model, no {"@path": ...} bindings, no {"@call": ...} function calls, no updateDataModel or deleteSurface messages.',
    '6. Properties that may be null can be left out.',
    '7. The block must be valid JSON: double-quoted keys and strings, no comments, no trailing commas.',
    "8. Use at most one block per reply. Use a component only when it fits better than prose; otherwise answer in plain text with no block. Do not repeat the block's data in your prose.",
    '',
    `Catalog "${CORGI_A2UI_CATALOG_ID}" (JSON Schema of each component; "description" says when to use it):`,
    JSON.stringify(catalog.components),
  ].join('\n')
}

function failure(code: DecodeErrorCode, errors: string[]): Decoded {
  return { ok: false, code, errors: errors.slice(0, MAX_REPORTED_ERRORS) }
}

function deeperThan(value: unknown, maxDepth: number): boolean {
  const pending: [unknown, number][] = [[value, 1]]
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [current, depth] = next
    if (typeof current !== 'object' || current === null) continue
    if (depth > maxDepth) return true
    for (const child of Object.values(current)) pending.push([child, depth + 1])
  }
  return false
}

function isDynamic(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(isDynamic)
  if (typeof value !== 'object' || value === null) return false
  if ('@path' in value || '@call' in value) return true
  return Object.values(value).some(isDynamic)
}

function componentOf(name: unknown): UiComponent | undefined {
  return ALL_COMPONENTS.find((component) => COMPONENT_NAME[component] === name)
}

function props(component: EnvelopeComponent): Record<string, unknown> {
  return Object.fromEntries(Object.entries(component).filter(([key]) => !ENVELOPE_KEYS.has(key)))
}

function unknownEnvelopeKeys(components: EnvelopeComponent[]): string[] {
  return [
    ...new Set(
      components.flatMap((component) =>
        Object.keys(component).filter((key) => key.startsWith('@') && !ENVELOPE_KEYS.has(key))
      )
    ),
  ]
}

function messageKind(value: z.infer<typeof a2uiMessage>): string {
  return Object.keys(value).find((key) => key !== 'version') ?? ''
}

function decodeMessages(messages: z.infer<typeof a2uiEnvelope>): Decoded {
  const unsupported = messages
    .map(messageKind)
    .filter((kind) => kind !== 'createSurface' && kind !== 'updateComponents')
  if (unsupported.length > 0) {
    return failure(
      'unsupported_message',
      unsupported.map((kind) => `${kind} is not supported.`)
    )
  }
  const creates = messages.flatMap((m) => ('createSurface' in m ? [m.createSurface] : []))
  if (creates.length > 1) return failure('too_many', ['Only one surface is allowed.'])
  const [create] = creates
  if (!create) return failure('unresolved', ['createSurface is missing.'])
  if (create.catalogId !== CORGI_A2UI_CATALOG_ID) {
    return failure('unknown_component', [`The catalogId must be ${CORGI_A2UI_CATALOG_ID}.`])
  }
  const updates = messages.flatMap((m) => ('updateComponents' in m ? [m.updateComponents] : []))
  if (updates.some((update) => update.surfaceId !== create.surfaceId)) {
    return failure('unresolved', ['updateComponents names a surface that was not created.'])
  }
  const components = [...(create.components ?? []), ...updates.flatMap((u) => u.components)]
  if (components.length > MAX_A2UI_COMPONENTS) {
    return failure('too_many', [`More than ${MAX_A2UI_COMPONENTS} components.`])
  }
  if (isDynamic(components)) {
    return failure('binding_unsupported', ['Data bindings and function calls are not supported.'])
  }
  const unknownKeys = unknownEnvelopeKeys(components)
  if (unknownKeys.length > 0) {
    return failure(
      'syntax',
      unknownKeys.map((key) => `${key} is not a component property.`)
    )
  }
  const byId = new Map(components.map((component) => [component.id, component]))
  const root = byId.get(ROOT_ID)
  if (!root) return failure('unresolved', [`No component has the id "${ROOT_ID}".`])
  if (root.component !== ROOT_COMPONENT) {
    return failure('unknown_component', [`The root component must be a ${ROOT_COMPONENT}.`])
  }
  const children = root.children
  if (typeof children === 'object' && children !== null && !Array.isArray(children)) {
    return failure('binding_unsupported', ['Template children are not supported.'])
  }
  if (!Array.isArray(children) || !children.every((id) => typeof id === 'string')) {
    return failure('syntax', [`${ROOT_COMPONENT}.children must be a list of ids.`])
  }
  if (children.length === 0) return failure('empty', [`The ${ROOT_COMPONENT} has no children.`])
  if (children.length > MAX_UI_PARTS) {
    return failure('too_many', [`The ${ROOT_COMPONENT} lists more than ${MAX_UI_PARTS} children.`])
  }
  if (new Set(children).size !== children.length) {
    return failure('syntax', [`The ${ROOT_COMPONENT} lists a child id more than once.`])
  }
  const items: DecodedItem[] = []
  for (const id of children) {
    const child = byId.get(id)
    if (!child) return failure('unresolved', [`No component has the id "${id}".`])
    const component = componentOf(child.component)
    const catalogId = child['@catalogId']
    if (!component || (catalogId !== undefined && catalogId !== CORGI_A2UI_CATALOG_ID)) {
      return failure('unknown_component', [`Unknown component ${String(child.component)}.`])
    }
    items.push({ component, args: fillNulls(componentGuides([component])[0].schema, props(child)) })
  }
  return { ok: true, items }
}

function decode(source: string): Decoded {
  if (Buffer.byteLength(source) > MAX_BLOCK_BYTES) {
    return failure('too_large', [`The block is larger than ${MAX_BLOCK_BYTES} bytes.`])
  }
  if (!source.trim()) return failure('empty', ['The block is empty.'])
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch (err) {
    return failure('syntax', [err instanceof Error ? err.message : String(err)])
  }
  if (deeperThan(value, MAX_A2UI_DEPTH)) {
    return failure('too_deep', [`Nesting is deeper than ${MAX_A2UI_DEPTH} levels.`])
  }
  if (!Array.isArray(value))
    return failure('syntax', ['The block must be a JSON array of messages.'])
  if (value.length > MAX_A2UI_MESSAGES) {
    return failure('too_many', [`More than ${MAX_A2UI_MESSAGES} messages.`])
  }
  const parsed = a2uiEnvelope.safeParse(value)
  if (!parsed.success) {
    return failure(
      'syntax',
      parsed.error.issues.map((issue) => `${issue.path.join('.') || 'message'}: ${issue.message}`)
    )
  }
  return decodeMessages(parsed.data)
}

export const a2uiFormat: OutputFormat = {
  mode: 'a2ui',
  fence: 'a2ui',
  label: 'A2UI',
  prompt,
  decode,
}
