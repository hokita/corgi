import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import Ajv2020 from 'ajv/dist/2020'
import {
  CORGI_A2UI_CATALOG_ID,
  MAX_A2UI_DEPTH,
  a2uiCatalog,
  a2uiEnvelope,
  a2uiFormat,
} from './a2ui'
import { renderBlock } from '../../core/blockRenderer'
import { RenderSession } from '../../core/renderTools'
import {
  validateChart,
  validateDiagram,
  validateFlashcards,
  validateSequence,
  validateTable,
} from '../shared/catalog'
import { MAX_BLOCK_BYTES } from '../../core/blockExtractor'
import { MAX_UI_PARTS } from '../../core/limits'
import { componentGuides } from '../../core/renderTools'
import type { Decoded } from './types'

const ALL = ['table', 'chart', 'diagram', 'sequence', 'flashcards'] as const

function fixture(name: string): string {
  return readFileSync(join(__dirname, 'fixtures', 'a2ui', name), 'utf8').trimEnd()
}

function items(decoded: Decoded) {
  if (!decoded.ok) throw new Error(`expected ok, got ${decoded.code}: ${decoded.errors.join('; ')}`)
  return decoded.items
}

type Catalog = {
  catalogId: string
  components: Record<string, Record<string, unknown>>
  $defs: Record<string, unknown>
}

describe('a2uiFormat', () => {
  it('is the a2ui mode with the a2ui fence', () => {
    expect(a2uiFormat.mode).toBe('a2ui')
    expect(a2uiFormat.fence).toBe('a2ui')
    expect(a2uiFormat.label).toBe('A2UI')
    expect(CORGI_A2UI_CATALOG_ID).toBe('https://corgi-8732c.web.app/a2ui/catalog/v1.json')
  })
})

describe('a2uiCatalog', () => {
  const catalog = a2uiCatalog([...ALL]) as Catalog

  it('is a v1.0 catalog definition with our id, a Column root and the five components', () => {
    expect(catalog).toMatchObject({
      $id: CORGI_A2UI_CATALOG_ID,
      catalogId: CORGI_A2UI_CATALOG_ID,
      protocolVersion: '1.0',
    })
    expect(Object.keys(catalog.components)).toEqual([
      'Column',
      'Table',
      'Chart',
      'Diagram',
      'Sequence',
      'Flashcards',
    ])
    expect(catalog.components.Column).toMatchObject({ allowedParents: ['Surface'] })
    expect(catalog.$defs).toHaveProperty('anyComponent')
    expect(catalog.$defs).toHaveProperty('anyFunction')
  })

  it('uses corgi props with a component constant, nullable props optional, and no top-level anyOf or oneOf', () => {
    const table = catalog.components.Table
    expect(table.properties).toMatchObject({ component: { const: 'Table' } })
    expect(table.required).toEqual(['id', 'component', 'columns', 'rows'])
    expect(Object.keys(table.properties as object).slice(0, 5)).toEqual([
      'id',
      '@catalogId',
      '@accessibility',
      '@metadata',
      'component',
    ])
    expect(table.description).toBe(
      componentGuides(['table'])[0].guidance.replace('After calling it', 'After the block')
    )
    for (const definition of Object.values(catalog.components)) {
      expect(definition).not.toHaveProperty('anyOf')
      expect(definition).not.toHaveProperty('oneOf')
    }
  })

  it('lists only enabled components', () => {
    const tableOnly = a2uiCatalog(['table']) as Catalog
    expect(Object.keys(tableOnly.components)).toEqual(['Column', 'Table'])
  })

  it('matches the checked-in catalog file served by the frontend', () => {
    const file = readFileSync(
      join(__dirname, '..', '..', '..', '..', 'frontend', 'public', 'a2ui', 'catalog', 'v1.json'),
      'utf8'
    )
    expect(file).toBe(JSON.stringify(a2uiCatalog([...ALL]), null, 2) + '\n')
  })
})

describe('a2uiEnvelope', () => {
  it("parses the spec's own contact form example", () => {
    const messages = fixture('spec-v1_0/contact_form_example.jsonl')
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(a2uiEnvelope.safeParse(messages).success).toBe(true)
  })
})

describe('a2uiFormat.prompt', () => {
  const prompt = a2uiFormat.prompt([...ALL])

  it('names the catalog id, the message order and the version, with one example', () => {
    expect(prompt).toContain(CORGI_A2UI_CATALOG_ID)
    expect(prompt).toContain('createSurface')
    expect(prompt).toContain('updateComponents')
    expect(prompt).toContain('"version":"1.0"')
    expect(prompt.match(/```a2ui\n/g)).toHaveLength(1)
  })

  it("includes each component's guidance and the catalog", () => {
    for (const guide of componentGuides([...ALL])) {
      expect(prompt).toContain(guide.guidance.split('.')[0])
    }
    expect(prompt).toContain(JSON.stringify(a2uiCatalog([...ALL]).components))
  })

  it('rules out bindings and other message types and names no render tool', () => {
    expect(prompt).toContain('@path')
    expect(prompt).toContain('updateDataModel')
    expect(prompt).not.toContain('render_')
    expect(prompt).not.toContain('fter calling it')
  })
})

describe('a2uiFormat.decode', () => {
  it.each([
    ['valid-table.json', 'table', validateTable],
    ['valid-chart.json', 'chart', validateChart],
    ['valid-diagram.json', 'diagram', validateDiagram],
    ['valid-sequence.json', 'sequence', validateSequence],
    ['valid-flashcards.json', 'flashcards', validateFlashcards],
  ] as const)('decodes %s into a valid %s', (name, component, validate) => {
    const [item] = items(a2uiFormat.decode(fixture(name)))
    expect(item.component).toBe(component)
    expect(validate(item.args).ok).toBe(true)
  })

  it('passes props through without the envelope keys and fills omitted nullable props', () => {
    const source = fixture('valid-table.json')
    const table = JSON.parse(source)[1].updateComponents.components.find(
      (c: { component: string }) => c.component === 'Table'
    )
    const [item] = items(a2uiFormat.decode(source))
    const props = Object.fromEntries(
      Object.entries(table).filter(([key]) => key !== 'id' && key !== 'component')
    )
    expect(item.args).toMatchObject(props)
    expect(item.args).not.toHaveProperty('id')
    expect(item.args).not.toHaveProperty('component')
  })

  it('keeps the order of the root Column children', () => {
    expect(items(a2uiFormat.decode(fixture('two-children.json'))).map((i) => i.component)).toEqual([
      'chart',
      'table',
    ])
  })

  it('accepts components sent inline in createSurface', () => {
    expect(items(a2uiFormat.decode(fixture('inline-components.json')))[0].component).toBe('table')
  })

  it('keeps HTML in a cell as a plain string', () => {
    const [item] = items(a2uiFormat.decode(fixture('html-in-cell.json')))
    expect(item.args).toMatchObject({ rows: [{ cells: ['<img src=x onerror=alert(1)>'] }] })
  })

  it.each([
    ['syntax-error.txt', 'syntax'],
    ['wrong-version.json', 'syntax'],
    ['foreign-catalog.json', 'unknown_component'],
    ['unknown-component.json', 'unknown_component'],
    ['root-not-column.json', 'unknown_component'],
    ['binding.json', 'binding_unsupported'],
    ['function-call.json', 'binding_unsupported'],
    ['template-children.json', 'binding_unsupported'],
    ['update-data-model.json', 'unsupported_message'],
    ['delete-surface.json', 'unsupported_message'],
    ['two-surfaces.json', 'too_many'],
    ['components-33.json', 'too_many'],
    ['messages-9.json', 'too_many'],
    ['missing-child.json', 'unresolved'],
    ['no-root.json', 'unresolved'],
    ['wrong-surface.json', 'unresolved'],
    ['empty-column.json', 'empty'],
  ])('rejects %s as %s', (name, code) => {
    expect(a2uiFormat.decode(fixture(name))).toMatchObject({ ok: false, code })
  })

  it("rejects the spec's contact form, which uses another catalog and a data model update", () => {
    const messages = fixture('spec-v1_0/contact_form_example.jsonl')
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(a2uiFormat.decode(JSON.stringify(messages)).ok).toBe(false)
  })

  it('rejects a non-array, an empty block and an oversize block', () => {
    expect(a2uiFormat.decode('{"version":"1.0"}')).toMatchObject({ ok: false, code: 'syntax' })
    expect(a2uiFormat.decode('  ')).toMatchObject({ ok: false, code: 'empty' })
    expect(a2uiFormat.decode(' '.repeat(MAX_BLOCK_BYTES + 1) + '[]')).toMatchObject({
      ok: false,
      code: 'too_large',
    })
  })
})

describe('the published catalog under a standard JSON Schema validator', () => {
  const spec = (name: string) => JSON.parse(fixture(`spec-v1_0/${name}`))
  const published = JSON.parse(
    readFileSync(
      join(__dirname, '..', '..', '..', '..', 'frontend', 'public', 'a2ui', 'catalog', 'v1.json'),
      'utf8'
    )
  )

  function validator() {
    const ajv = new Ajv2020({ strict: false, allErrors: true })
    ajv.addSchema(spec('common_types.json'))
    ajv.addSchema(published)
    return ajv
  }

  function componentsOf(name: string): Record<string, unknown>[] {
    const messages = JSON.parse(fixture(name))
    return messages.flatMap(
      (m: {
        createSurface?: { components?: unknown[] }
        updateComponents?: { components: unknown[] }
      }) => [...(m.createSurface?.components ?? []), ...(m.updateComponents?.components ?? [])]
    )
  }

  function catalogErrors(component: Record<string, unknown>): unknown {
    const ajv = validator()
    const validate = ajv.compile({
      $ref: `${CORGI_A2UI_CATALOG_ID}#/components/${String(component.component)}`,
    })
    return validate(component) ? null : validate.errors
  }

  it('is a valid catalog definition', () => {
    const ajv = validator()
    const validate = ajv.compile(spec('catalog_definition.json'))
    expect(validate(published) ? null : validate.errors).toBeNull()
  })

  it.each([
    'valid-table.json',
    'valid-chart.json',
    'valid-diagram.json',
    'valid-sequence.json',
    'valid-flashcards.json',
    'two-children.json',
    'inline-components.json',
    'html-in-cell.json',
  ])('accepts every component of %s', (name) => {
    for (const component of componentsOf(name)) {
      expect(catalogErrors(component)).toBeNull()
    }
  })

  it('accepts the envelope properties the spec defines', () => {
    const table = componentsOf('valid-table.json').find((c) => c.component === 'Table')
    const withEnvelope = {
      ...table,
      '@catalogId': CORGI_A2UI_CATALOG_ID,
      '@accessibility': { label: 'Rent table' },
      '@metadata': { extensions: {} },
    }
    expect(catalogErrors(withEnvelope)).toBeNull()
    const messages = JSON.parse(fixture('valid-table.json'))
    const components = messages[1].updateComponents.components
    const index = components.findIndex((c: { component: string }) => c.component === 'Table')
    components[index] = withEnvelope
    expect(a2uiFormat.decode(JSON.stringify(messages)).ok).toBe(true)
  })

  it('rejects an envelope property the spec does not define, in the catalog and in the decoder', () => {
    const messages = JSON.parse(fixture('valid-table.json'))
    const components = messages[1].updateComponents.components
    const index = components.findIndex((c: { component: string }) => c.component === 'Table')
    components[index] = { ...components[index], '@style': 'bold' }
    expect(catalogErrors(components[index])).not.toBeNull()
    expect(a2uiFormat.decode(JSON.stringify(messages))).toMatchObject({ ok: false, code: 'syntax' })
  })
})

describe('a2uiFormat.decode nesting bound', () => {
  function nested(depth: number): string {
    return '['.repeat(depth) + ']'.repeat(depth)
  }

  function withDeepCaption(depth: number): string {
    const messages = JSON.parse(fixture('valid-table.json'))
    const table = messages[1].updateComponents.components.find(
      (c: { component: string }) => c.component === 'Table'
    )
    table.caption = '__DEEP__'
    return JSON.stringify(messages).replace('"__DEEP__"', nested(depth))
  }

  it('allows at most 24 levels', () => {
    expect(MAX_A2UI_DEPTH).toBe(24)
  })

  it('rejects 4,000 nested arrays under the byte cap as too_deep instead of throwing', () => {
    const source = nested(4000)
    expect(Buffer.byteLength(source)).toBeLessThan(MAX_BLOCK_BYTES)
    expect(a2uiFormat.decode(source)).toMatchObject({ ok: false, code: 'too_deep' })
  })

  it('rejects a component property nested 4,000 deep as too_deep', () => {
    expect(a2uiFormat.decode(withDeepCaption(4000))).toMatchObject({ ok: false, code: 'too_deep' })
  })

  it('counts every array and object level, so 25 levels fail and 24 do not', () => {
    expect(a2uiFormat.decode(nested(25))).toMatchObject({ ok: false, code: 'too_deep' })
    expect(a2uiFormat.decode(nested(24))).not.toMatchObject({ code: 'too_deep' })
  })

  it('gives the normal fallback through renderBlock', () => {
    const result = renderBlock(withDeepCaption(4000), a2uiFormat, new RenderSession(['table']), {
      hasData: false,
    })
    expect(result.failures).toEqual(['too_deep'])
    expect(result.items[0]).toMatchObject({ type: 'notice', kind: 'ui_fallback' })
  })
})

describe('a2uiFormat.decode root children bound', () => {
  function withChildren(children: string[], extra: Record<string, unknown>[] = []): string {
    const messages = JSON.parse(fixture('valid-table.json'))
    const components = messages[1].updateComponents.components
    const root = components.find((c: { id: string }) => c.id === 'root')
    root.children = children
    components.push(...extra)
    return JSON.stringify(messages)
  }

  function tableId(): string {
    const messages = JSON.parse(fixture('valid-table.json'))
    return messages[1].updateComponents.components.find(
      (c: { component: string }) => c.component === 'Table'
    ).id
  }

  function copies(count: number): Record<string, unknown>[] {
    const messages = JSON.parse(fixture('valid-table.json'))
    const table = messages[1].updateComponents.components.find(
      (c: { component: string }) => c.component === 'Table'
    )
    return Array.from({ length: count }, (_, i) => ({ ...table, id: `copy${i}` }))
  }

  it('rejects one id repeated thousands of times under the byte cap as too_many', () => {
    const source = withChildren(Array.from({ length: 5000 }, () => tableId()))
    expect(Buffer.byteLength(source)).toBeLessThan(MAX_BLOCK_BYTES)
    expect(a2uiFormat.decode(source)).toMatchObject({ ok: false, code: 'too_many' })
  })

  it(`allows ${MAX_UI_PARTS} distinct children and rejects one more`, () => {
    const four = copies(MAX_UI_PARTS)
    expect(
      a2uiFormat.decode(
        withChildren(
          four.map((c) => String(c.id)),
          four
        )
      ).ok
    ).toBe(true)
    const five = copies(MAX_UI_PARTS + 1)
    expect(
      a2uiFormat.decode(
        withChildren(
          five.map((c) => String(c.id)),
          five
        )
      )
    ).toMatchObject({
      ok: false,
      code: 'too_many',
    })
  })

  it('rejects a repeated child id', () => {
    expect(a2uiFormat.decode(withChildren([tableId(), tableId()]))).toMatchObject({
      ok: false,
      code: 'syntax',
    })
  })

  it('rejects the root listing itself, so no cycle can form', () => {
    expect(a2uiFormat.decode(withChildren(['root']))).toMatchObject({
      ok: false,
      code: 'unknown_component',
    })
  })

  it('advertises the same bound in the catalog', () => {
    const column = (a2uiCatalog(['table']) as Catalog).components.Column as {
      properties: { children: Record<string, unknown> }
    }
    expect(column.properties.children).toMatchObject({ maxItems: MAX_UI_PARTS, uniqueItems: true })
  })

  it('gives the normal fallback through renderBlock', () => {
    const result = renderBlock(
      withChildren(Array.from({ length: 5000 }, () => tableId())),
      a2uiFormat,
      new RenderSession(['table']),
      { hasData: false }
    )
    expect(result.failures).toEqual(['too_many'])
    expect(result.rendered).toBe(0)
    expect(result.items[0]).toMatchObject({ type: 'notice', kind: 'ui_fallback' })
  })
})
