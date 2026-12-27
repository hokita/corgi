import { describe, expect, it } from 'vitest'
import catalog from '../shared/a2ui-agent-catalog.json'
import { CORGI_A2UI_AGENT_CATALOG_ID } from './a2uiAgentCatalog'
import { A2UI_SUMMARY_FIELDS, a2uiSummary } from './a2uiSummary'
import { MAX_OPENUI_SUMMARY_CHARS } from './openuiProgram'

type Component = Record<string, unknown>

function surface(components: Component[], dataModel?: unknown): unknown[] {
  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'main',
        catalogId: CORGI_A2UI_AGENT_CATALOG_ID,
        components,
        ...(dataModel !== undefined && { dataModel }),
      },
    },
  ]
}

function column(...children: Component[]): Component[] {
  return [{ id: 'root', component: 'Column', children: children.map((c) => c.id) }, ...children]
}

function buttonOnly(button: Component, label: Component): Component[] {
  return [{ id: 'root', component: 'Column', children: [button.id] }, button, label]
}

const text = (id: string, value: unknown): Component => ({ id, component: 'Text', text: value })

interface Sample {
  components: Component[]
  dataModel?: unknown
  shows: string[]
  hides?: string[]
}

const SAMPLES: Record<string, Sample> = {
  Text: {
    components: column(text('a', '**Bold** [Guide](https://e.example/g)')),
    shows: ['**Bold** [Guide](https://e.example/g)'],
  },
  Icon: {
    components: column({ id: 'i', component: 'Icon', name: 'star' }, text('a', 'After')),
    shows: ['After'],
    hides: ['star'],
  },
  Row: {
    components: [
      { id: 'root', component: 'Row', children: ['x', 'y'], justify: 'start' },
      text('x', 'Left'),
      text('y', 'Right'),
    ],
    shows: ['Left\n\nRight'],
    hides: ['start'],
  },
  Column: { components: column(text('a', 'Top'), text('b', 'Bottom')), shows: ['Top\n\nBottom'] },
  List: {
    components: [
      { id: 'root', component: 'List', children: { path: '/shops', componentId: 'shop' } },
      { id: 'shop', component: 'Text', text: { '@path': 'name' } },
    ],
    dataModel: { shops: [{ name: 'Menbaka' }, { name: 'Asahi' }] },
    shows: ['Menbaka\n\nAsahi'],
  },
  Card: {
    components: [{ id: 'root', component: 'Card', child: 'a' }, text('a', 'Inside a card')],
    shows: ['Inside a card'],
  },
  Tabs: {
    components: [
      {
        id: 'root',
        component: 'Tabs',
        tabs: [
          { title: 'Tab one', child: 'a' },
          { title: 'Tab two', child: 'b' },
        ],
      },
      text('a', 'First body'),
      text('b', 'Second body'),
    ],
    shows: ['Tab one\n\nFirst body\n\nTab two\n\nSecond body'],
  },
  Divider: {
    components: column(
      text('a', 'Above'),
      { id: 'd', component: 'Divider', axis: 'horizontal' },
      text('b', 'Below')
    ),
    shows: ['Above\n\nBelow'],
    hides: ['horizontal'],
  },
  Button: {
    components: buttonOnly(
      {
        id: 'b',
        component: 'Button',
        child: 'l',
        variant: 'primary',
        action: { event: { name: 'plan_trip' } },
      },
      text('l', 'Plan my trip')
    ),
    shows: ['Plan my trip'],
    hides: ['plan_trip', 'primary'],
  },
  TextField: {
    components: column({
      id: 'f',
      component: 'TextField',
      label: 'Your name',
      value: { '@path': '/form/name' },
      placeholder: 'Type it',
      variant: 'shortText',
    }),
    dataModel: { form: { name: 'Hana' } },
    shows: ['Your name: Hana'],
    hides: ['shortText'],
  },
  CheckBox: {
    components: column({ id: 'c', component: 'CheckBox', label: 'Keep it cheap', value: true }),
    shows: ['Keep it cheap'],
  },
  ChoicePicker: {
    components: column({
      id: 'p',
      component: 'ChoicePicker',
      label: 'Budget',
      options: [
        { label: 'Low', value: 'low' },
        { label: 'Moderate', value: 'moderate' },
      ],
      value: ['moderate'],
      variant: 'mutuallyExclusive',
    }),
    shows: ['Budget\n- Low\n- Moderate'],
    hides: ['mutuallyExclusive', 'low\n'],
  },
  Slider: {
    components: column({
      id: 's',
      component: 'Slider',
      label: 'Sights a day',
      min: 1,
      max: 6,
      value: 3,
    }),
    shows: ['Sights a day: 3 (1–6)'],
  },
  DateTimeInput: {
    components: column({
      id: 'd',
      component: 'DateTimeInput',
      label: 'Arrival',
      value: '2026-12-24',
      enableDate: true,
    }),
    shows: ['Arrival: 2026-12-24'],
  },
  Table: {
    components: column({
      id: 't',
      component: 'Table',
      title: 'Rent',
      columns: [{ label: 'City' }, { label: 'Rent' }],
      rows: [{ cells: ['Tokyo', 152000] }],
    }),
    shows: ['| City | Rent |', '| Tokyo |'],
  },
  Chart: {
    components: column({
      id: 'c',
      component: 'Chart',
      kind: 'bar',
      title: 'Spend',
      x: { label: 'Month', type: 'category', values: ['Jan', 'Feb'] },
      series: [{ label: 'Food', values: [10, 20] }],
    }),
    shows: ['Spend', 'Food'],
  },
  Diagram: {
    components: column({
      id: 'g',
      component: 'Diagram',
      kind: 'flowchart',
      title: 'Sign-in',
      nodes: [
        { id: 'app', label: 'App' },
        { id: 'auth', label: 'Auth server' },
      ],
      edges: [{ from: 'app', to: 'auth', label: 'code' }],
    }),
    shows: ['Sign-in', 'App', 'Auth server'],
  },
  Sequence: {
    components: column({
      id: 'q',
      component: 'Sequence',
      title: 'Token exchange',
      participants: [
        { id: 'c', label: 'Client' },
        { id: 'a', label: 'Auth' },
      ],
      messages: [{ from: 'c', to: 'a', label: 'POST /token' }],
    }),
    shows: ['Token exchange', 'POST /token'],
  },
  Flashcards: {
    components: column({
      id: 'f',
      component: 'Flashcards',
      title: 'get',
      cards: [{ front: 'get up', back: 'rise from bed' }],
    }),
    shows: ['get up', 'rise from bed'],
  },
}

describe('a2uiSummary coverage', () => {
  const names = Object.keys(catalog.components).sort()

  it('has a sample for every catalog component', () => {
    expect(Object.keys(SAMPLES).sort()).toEqual(names)
  })

  it('declares how every catalog component is summarised', () => {
    expect(Object.keys(A2UI_SUMMARY_FIELDS).sort()).toEqual(names)
  })

  it.each(Object.entries(SAMPLES))('summarises %s by its visible content', (_, sample) => {
    const summary = a2uiSummary(surface(sample.components, sample.dataModel))
    for (const shown of sample.shows) expect(summary).toContain(shown)
    for (const hidden of sample.hides ?? []) expect(`${summary}\n`).not.toContain(hidden)
  })
})

describe('a2uiSummary', () => {
  it('stores an unknown Sequence participant in the outline as escaped text (Codex 5055880700)', () => {
    const components = column({
      id: 'q',
      component: 'Sequence',
      title: 'Calls',
      participants: [{ id: 'a', label: 'App' }],
      messages: [{ from: '![remote](https://example.com/pixel.png)', to: 'a', label: 'hi' }],
    })
    expect(a2uiSummary(surface(components))).toContain(
      '1. \\!\\[remote\\](https://example.com/pixel.png) → App: hi'
    )
  })

  it('summarises a Diagram that breaks a rule as its notice and outline', () => {
    const components = column(
      { id: 'intro', component: 'Text', text: 'Before' },
      {
        id: 'flow',
        component: 'Diagram',
        kind: 'flowchart',
        title: 'Dup',
        nodes: [
          { id: 'a', label: 'A' },
          { id: 'a', label: 'B' },
        ],
        edges: [{ from: 'a', to: 'a' }],
      }
    )
    expect(a2uiSummary(surface(components)).split('\n\n')).toEqual([
      'Before',
      "This diagram couldn't be shown.",
      '**Dup**',
      ['1. A', '   - → B', '2. B', '   - → B'].join('\n'),
    ])
  })

  it('turns links the link policy rejects into plain text', () => {
    expect(a2uiSummary(surface(column(text('a', '[Go](http://example.com)'))))).toBe('Go')
  })

  it('fills formatString placeholders from the data model', () => {
    const components = column(
      text('a', { '@call': 'formatString', args: { value: 'Total: ${/budget/total} JPY' } })
    )
    expect(a2uiSummary(surface(components, { budget: { total: 237000 } }))).toBe(
      'Total: 237000 JPY'
    )
  })

  it('applies updateDataModel messages before resolving bindings', () => {
    const messages = [
      ...surface(column(text('a', { '@path': '/greeting' })), { greeting: 'old' }),
      { version: '1.0', updateDataModel: { surfaceId: 'main', path: '/greeting', value: 'Hello' } },
    ]
    expect(a2uiSummary(messages)).toBe('Hello')
  })

  it('leaves out a binding with no value', () => {
    expect(
      a2uiSummary(surface(column(text('a', { '@path': '/missing' }), text('b', 'Kept'))))
    ).toBe('Kept')
  })

  it('shows an openUrl button as a markdown link', () => {
    const components = buttonOnly(
      {
        id: 'b',
        component: 'Button',
        child: 'l',
        action: { functionCall: { '@call': 'openUrl', args: { url: 'https://e.example/map' } } },
      },
      text('l', 'Open map')
    )
    expect(a2uiSummary(surface(components))).toBe('[Open map](https://e.example/map)')
  })

  it('is at most 2,000 characters', () => {
    const many = Array.from({ length: 60 }, (_, i) => text(`t${i}`, `Line ${i} `.repeat(10)))
    const summary = a2uiSummary(surface(column(...many)))
    expect(summary.length).toBeLessThanOrEqual(MAX_OPENUI_SUMMARY_CHARS)
    expect(summary.endsWith('…')).toBe(true)
  })

  it('is empty for messages it cannot read', () => {
    expect(a2uiSummary([])).toBe('')
  })
})

describe('a2uiSummary on shared references', () => {
  it('stops expanding within its visit budget', () => {
    const levels = 8
    const components: Component[] = [
      { id: 'root', component: 'Column', children: ['c0'] },
      ...Array.from({ length: levels - 1 }, (_, i) => ({
        id: `c${i}`,
        component: 'Column',
        children: Array.from({ length: 10 }, () => `c${i + 1}`),
      })),
      text(`c${levels - 1}`, 'leaf'),
    ]
    const started = performance.now()
    const summary = a2uiSummary(surface(components))
    expect(performance.now() - started).toBeLessThan(200)
    expect(summary.startsWith('leaf')).toBe(true)
    expect(summary.length).toBeLessThanOrEqual(MAX_OPENUI_SUMMARY_CHARS)
  })
})

describe('a2uiSummary openUrl targets', () => {
  const button = (url: unknown): Component => ({
    id: 'b',
    component: 'Button',
    child: 'l',
    action: { functionCall: { '@call': 'openUrl', args: { url } } },
  })

  it('links a URL bound in the data model', () => {
    const messages = surface(buttonOnly(button({ '@path': '/site' }), text('l', 'Site')), {
      site: 'https://example.com/a',
    })
    expect(a2uiSummary(messages)).toBe('[Site](https://example.com/a)')
  })

  it('links a URL built by formatString', () => {
    const url = { '@call': 'formatString', args: { value: 'https://example.com/s/${/id}' } }
    const messages = surface(buttonOnly(button(url), text('l', 'Shop')), { id: 42 })
    expect(a2uiSummary(messages)).toBe('[Shop](https://example.com/s/42)')
  })

  it('keeps only the label when the bound value is not an https URL', () => {
    const messages = surface(buttonOnly(button({ '@path': '/site' }), text('l', 'Site')), {
      site: 'http://example.com/a',
    })
    expect(a2uiSummary(messages)).toBe('Site')
  })
})

describe('a2uiSummary dynamic text', () => {
  it('picks the pluralize branch from the resolved count', () => {
    const seats = {
      '@call': 'pluralize',
      args: { value: { '@path': '/seats' }, zero: 'No seats available', other: 'Seats available' },
    }
    expect(a2uiSummary(surface(column(text('t', seats)), { seats: 0 }))).toBe('No seats available')
    expect(a2uiSummary(surface(column(text('t', seats)), { seats: 4 }))).toBe('Seats available')
  })

  it('evaluates function calls nested in formatString', () => {
    const cost = {
      '@call': 'formatString',
      args: { value: "Cost: ${formatCurrency(value:${/cost}, currency:'JPY')}" },
    }
    expect(a2uiSummary(surface(column(text('t', cost)), { cost: 152000 }))).toBe(
      'Cost: ¥152,000.00'
    )
  })
})

describe('a2uiSummary on self-referencing and chained templates', () => {
  const fs = (path: string) => ({ '@call': 'formatString', args: { value: { '@path': path } } })
  const nested = (path: string) => '${formatString(value:${' + path + '})}'

  function timed(model: Record<string, unknown>): { summary: string; ms: number } {
    const started = performance.now()
    const summary = a2uiSummary(surface(column(text('a', fs('/x0')), text('b', 'after')), model))
    return { summary, ms: performance.now() - started }
  }

  it('stops a data-model string that formats itself', () => {
    const { summary, ms } = timed({ x0: `loop ${nested('/x0')} end` })
    expect(ms).toBeLessThan(200)
    expect(summary).toBe('loop  end\n\nafter')
  })

  it('resolves a short chain', () => {
    const model = { x0: nested('/x1'), x1: nested('/x2'), x2: 'end' }
    expect(timed(model).summary).toBe('end\n\nafter')
  })

  it('stops a long finite chain at the depth limit with empty text for that part', () => {
    const model: Record<string, unknown> = { x199: 'end' }
    for (let i = 0; i < 199; i++) model[`x${i}`] = nested(`/x${i + 1}`)
    const { summary, ms } = timed(model)
    expect(ms).toBeLessThan(200)
    expect(summary).toBe('after')
  })

  it('stops a chain that interpolates the next string twice within the character budget', () => {
    const model: Record<string, unknown> = { x6: 'ab'.repeat(500) }
    for (let i = 0; i < 6; i++) model[`x${i}`] = nested(`/x${i + 1}`) + nested(`/x${i + 1}`)
    const { summary, ms } = timed(model)
    expect(ms).toBeLessThan(200)
    expect(summary.length).toBeLessThanOrEqual(MAX_OPENUI_SUMMARY_CHARS)
    expect(summary.startsWith('abab')).toBe(true)
    expect(summary.endsWith('\n\nafter')).toBe(true)
  })
})
