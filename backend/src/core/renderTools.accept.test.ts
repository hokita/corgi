import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { RenderSession, componentGuides, renderToolSpecs } from './renderTools'
import { MAX_UI_PARTS } from './limits'
import { chartProps, tableProps } from '../ui/shared/catalog'
import type { TableProps } from '../ui/shared/catalog'
import { CORGI_A2UI_AGENT_CATALOG_ID } from '../ui/formats/a2uiAgentCatalog'

const table: TableProps = {
  title: 'Rent',
  columns: [
    { label: 'City', align: null, format: null },
    { label: 'Yen', align: null, format: 'currency' },
  ],
  rows: [{ cells: ['Tokyo', 152000] }],
  caption: null,
}

const chart = {
  kind: 'bar',
  title: 'Rent',
  x: { label: 'City', type: 'category', values: ['Tokyo', 'Osaka'] },
  series: [{ label: 'Rent', values: [152000, 98000] }],
  yLabel: null,
  unit: null,
  stacked: null,
}

describe('RenderSession.accept', () => {
  it('validates like handle', () => {
    const viaHandle = new RenderSession(['table']).handle({
      callId: 'c1',
      name: 'render_table',
      args: table,
    })
    const viaAccept = new RenderSession(['table']).accept('table', table, { hasData: false })
    expect(viaAccept).toEqual(viaHandle)
  })

  it('reports invalid props with the failure "invalid"', () => {
    const outcome = new RenderSession(['table']).accept(
      'table',
      { ...table, rows: [{ cells: ['x'] }] },
      { hasData: false }
    )
    expect(outcome.item).toBeUndefined()
    expect(outcome.failure).toBe('invalid')
  })

  it('reports a chart without data with the failure "refused"', () => {
    const outcome = new RenderSession(['chart']).accept('chart', chart, { hasData: false })
    expect(outcome.failure).toBe('refused')
    expect(
      new RenderSession(['chart']).accept('chart', chart, { hasData: true }).item
    ).toBeDefined()
  })

  it('reports a component that is not enabled with the failure "unknown_component"', () => {
    const outcome = new RenderSession(['table']).accept('chart', chart, { hasData: true })
    expect(outcome.failure).toBe('unknown_component')
  })

  it('reports a component over the storage budget with the failure "over_budget"', () => {
    const big = {
      ...table,
      title: null,
      columns: [{ label: 'Note', align: null, format: null }],
      rows: Array.from({ length: 120 }, () => ({ cells: ['*'.repeat(500)] })),
    }
    const session = new RenderSession(['table'])
    let outcome = session.accept('table', big, { hasData: false })
    for (let i = 0; i < 10 && outcome.failure === undefined; i++) {
      outcome = session.accept('table', big, { hasData: false })
    }
    expect(outcome.failure).toBe('over_budget')
  })

  it('shows a valid component past the part cap as text without a failure', () => {
    const session = new RenderSession(['table'])
    for (let i = 0; i < MAX_UI_PARTS; i++) session.accept('table', table, { hasData: false })
    const outcome = session.accept('table', table, { hasData: false })
    expect(outcome.item).toBeUndefined()
    expect(outcome.fallbackText).toContain('Tokyo')
    expect(outcome.failure).toBeUndefined()
  })
})

describe('componentGuides', () => {
  it('returns enabled components in catalog order with the start of their tool description and full schema', () => {
    const guides = componentGuides(['chart', 'table'])
    expect(guides.map((g) => g.component)).toEqual(['table', 'chart'])
    const specs = renderToolSpecs(['table', 'chart'])
    guides.forEach((guide, i) => expect(specs[i].description.startsWith(guide.guidance)).toBe(true))
    expect(guides[0].schema).toEqual(z.toJSONSchema(tableProps))
    expect(guides[1].schema).toEqual(z.toJSONSchema(chartProps))
  })
})

describe('RenderSession.accept for an OpenUI program', () => {
  const source = [
    'root = Card([header, list])',
    'header = CardHeader("Kyoto ramen")',
    'list = ListBlock([ListItem("Menbaka Ichidai", "Fire ramen")])',
  ].join('\n')

  it('keeps the program as one ui part with its text summary as fallback', () => {
    const outcome = new RenderSession([]).accept('openui', { source }, { hasData: false })
    expect(outcome.item).toEqual({
      type: 'ui',
      component: 'openui',
      version: 1,
      props: { source },
      fallbackText: 'Kyoto ramen\n\nMenbaka Ichidai\n\nFire ramen',
    })
    expect(outcome.result).toEqual({ ok: true })
  })

  it('counts against the part cap like any component', () => {
    const session = new RenderSession(['table'])
    for (let i = 0; i < MAX_UI_PARTS; i++) session.accept('table', table, { hasData: false })
    const outcome = session.accept('openui', { source }, { hasData: false })
    expect(outcome.item).toBeUndefined()
    expect(outcome.fallbackText).toContain('Menbaka Ichidai')
    expect(outcome.overflow).toBe(true)
  })

  it('refuses a program over the storage budget with "over_budget"', () => {
    const big = `root = Card([TextContent("${'x'.repeat(95 * 1024)}")])`
    const session = new RenderSession([], 10)
    let outcome = session.accept('openui', { source: big }, { hasData: false })
    for (let i = 0; i < 10 && outcome.failure === undefined; i++) {
      outcome = session.accept('openui', { source: big }, { hasData: false })
    }
    expect(outcome.failure).toBe('over_budget')
  })

  it('rejects args without a source as "invalid"', () => {
    const outcome = new RenderSession([]).accept('openui', { source: 42 } as never, {
      hasData: false,
    })
    expect(outcome.failure).toBe('invalid')
  })
})

describe('RenderSession.accept for an OpenUI program with Flashcards', () => {
  const source = [
    'root = Card([deck])',
    'deck = Flashcards("Phrasal verbs", [{front: "get up", back: "rise from bed"}])',
  ].join('\n')

  it('refuses Flashcards without study material, like render_flashcards', () => {
    const program = new RenderSession(['flashcards']).accept(
      'openui',
      { source },
      { hasData: true }
    )
    const tool = new RenderSession(['flashcards']).accept(
      'flashcards',
      {
        title: 'Phrasal verbs',
        cards: [{ front: 'get up', back: 'rise from bed', note: null, tag: null }],
      },
      { hasData: true }
    )
    expect(tool.failure).toBe('refused')
    expect(program.failure).toBe('refused')
    expect(program.item).toBeUndefined()
    expect(program.result).toEqual(tool.result)
  })

  it('accepts Flashcards once the conversation has study material', () => {
    const outcome = new RenderSession([]).accept(
      'openui',
      { source },
      { hasData: false, studyMaterial: true }
    )
    expect(outcome.item).toMatchObject({ component: 'openui' })
  })
})

describe('RenderSession.accept for an A2UI surface', () => {
  const surface = (components: Record<string, unknown>[]) => [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'answer',
        catalogId: CORGI_A2UI_AGENT_CATALOG_ID,
        components: [
          { id: 'root', component: 'Column', children: components.map((c) => c.id) },
          ...components,
        ],
      },
    },
  ]
  const messages = surface([
    { id: 'h', component: 'Text', text: 'Kyoto ramen' },
    { id: 'n', component: 'Text', text: 'Menbaka Ichidai' },
  ])

  it('keeps the surface as one ui part with its text summary as fallback', () => {
    const outcome = new RenderSession([]).accept('a2ui', { messages }, { hasData: false })
    expect(outcome.item).toEqual({
      type: 'ui',
      component: 'a2ui',
      version: 1,
      props: { messages },
      fallbackText: 'Kyoto ramen\n\nMenbaka Ichidai',
    })
    expect(outcome.result).toEqual({ ok: true })
  })

  it('counts against the part cap like any component', () => {
    const session = new RenderSession(['table'])
    for (let i = 0; i < MAX_UI_PARTS; i++) session.accept('table', table, { hasData: false })
    const outcome = session.accept('a2ui', { messages }, { hasData: false })
    expect(outcome.item).toBeUndefined()
    expect(outcome.fallbackText).toContain('Menbaka Ichidai')
    expect(outcome.overflow).toBe(true)
  })

  it('refuses a Chart without data from this conversation, like render_chart', () => {
    const withChart = surface([{ id: 'c', component: 'Chart', ...chart }])
    const program = new RenderSession(['chart']).accept(
      'a2ui',
      { messages: withChart },
      { hasData: false }
    )
    const tool = new RenderSession(['chart']).accept('chart', chart, { hasData: false })
    expect(tool.failure).toBe('refused')
    expect(program.failure).toBe('refused')
    expect(program.result).toEqual(tool.result)
  })

  it('refuses Flashcards without study material, like render_flashcards', () => {
    const deck = surface([
      {
        id: 'd',
        component: 'Flashcards',
        title: 'Verbs',
        cards: [{ front: 'get up', back: 'rise' }],
      },
    ])
    expect(
      new RenderSession([]).accept('a2ui', { messages: deck }, { hasData: true }).failure
    ).toBe('refused')
    expect(
      new RenderSession([]).accept(
        'a2ui',
        { messages: deck },
        { hasData: true, studyMaterial: true }
      ).item
    ).toMatchObject({ component: 'a2ui' })
  })

  it('keeps a surface with one bad formatNumber and summarizes its other parts', () => {
    const bad = surface([
      { id: 'h', component: 'Text', text: 'Kyoto ramen' },
      {
        id: 'n',
        component: 'Text',
        text: { '@call': 'formatNumber', args: { value: 12, decimals: -1 } },
      },
      { id: 'f', component: 'Text', text: 'Menbaka Ichidai' },
    ])
    const outcome = new RenderSession([]).accept('a2ui', { messages: bad }, { hasData: false })
    expect(outcome.result).toEqual({ ok: true })
    expect(outcome.item).toMatchObject({
      component: 'a2ui',
      fallbackText: 'Kyoto ramen\n\nMenbaka Ichidai',
    })
  })

  it('rejects args without messages as "invalid"', () => {
    const outcome = new RenderSession([]).accept('a2ui', { messages: 'x' } as never, {
      hasData: false,
    })
    expect(outcome.failure).toBe('invalid')
  })
})
