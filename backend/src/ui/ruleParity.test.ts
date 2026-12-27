import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RenderSession } from '../core/renderTools'
import type { UiComponent } from '../providers/AIProvider'
import {
  MAX_FLASHCARDS,
  MAX_UI_PROPS_BYTES,
  VALIDATOR_RULES,
  validateChart,
  validateDiagram,
  validateFlashcards,
  validateSequence,
  validateTable,
} from './shared/catalog'
import type { RuledComponent, Validation } from './shared/catalog'
import { a2uiAgentFormat } from './formats/a2uiAgent'
import { openUILibraryFormat } from './formats/openuiLibrary'

const ALL: UiComponent[] = ['table', 'chart', 'diagram', 'sequence', 'flashcards']
const HUGE = 'x'.repeat(MAX_UI_PROPS_BYTES)

const VALIDATORS: Record<RuledComponent, (value: unknown) => Validation<unknown>> = {
  table: validateTable,
  chart: validateChart,
  diagram: validateDiagram,
  sequence: validateSequence,
  flashcards: validateFlashcards,
}

const table = {
  title: null,
  columns: [
    { label: 'City', align: null, format: null },
    { label: 'Rent', align: null, format: 'currency' },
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

const diagram = {
  kind: 'state',
  title: 'Door',
  direction: null,
  nodes: [
    { id: 'start', label: 'Start', shape: 'start', tone: null },
    { id: 'open', label: 'Open', shape: 'state', tone: null },
    { id: 'shut', label: 'Shut', shape: 'state', tone: null },
  ],
  edges: [
    { from: 'start', to: 'shut', label: null },
    { from: 'shut', to: 'open', label: 'push' },
  ],
  caption: null,
}

const sequence = {
  title: 'Login',
  participants: [
    { id: 'app', label: 'App' },
    { id: 'api', label: 'API' },
  ],
  messages: [{ from: 'app', to: 'api', label: 'POST /login', style: 'call' }],
  caption: null,
}

const flashcards = {
  title: 'Articles',
  cards: [{ front: 'I saw ___ cat', back: 'a', note: null, tag: null }],
}

const BASES: Record<RuledComponent, Record<string, unknown>> = {
  table,
  chart,
  diagram,
  sequence,
  flashcards,
}

const VIOLATIONS: Record<string, () => Record<string, unknown>> = {
  'table.row_cells': () => ({ ...table, rows: [{ cells: ['Tokyo'] }] }),
  'table.props_size': () => ({
    ...table,
    rows: Array.from({ length: 140 }, () => ({ cells: ['x'.repeat(500), 1] })),
  }),
  'chart.series_length': () => ({ ...chart, series: [{ label: 'Rent', values: [1] }] }),
  'chart.stacked_bar_only': () => ({ ...chart, kind: 'line', stacked: true }),
  'chart.has_values': () => ({ ...chart, series: [{ label: 'Rent', values: [null, null] }] }),
  'chart.props_size': () => ({
    ...chart,
    x: { ...chart.x, values: Array.from({ length: 500 }, (_, i) => `${i}`.padEnd(80, 'x')) },
    series: Array.from({ length: 6 }, () => ({
      label: 'Rent',
      values: Array.from({ length: 500 }, () => 123456789.123),
    })),
  }),
  'diagram.id_pattern': () => ({
    ...diagram,
    nodes: diagram.nodes.map((n, i) => (i === 1 ? { ...n, id: 'Open' } : n)),
    edges: [diagram.edges[0], { from: 'shut', to: 'Open', label: 'push' }],
  }),
  'diagram.unique_ids': () => ({
    ...diagram,
    nodes: diagram.nodes.map((n, i) => (i === 2 ? { ...n, id: 'open' } : n)),
    edges: [{ from: 'start', to: 'open', label: null }],
  }),
  'diagram.state_shapes': () => ({
    ...diagram,
    nodes: diagram.nodes.map((n, i) => (i === 1 ? { ...n, shape: 'decision' } : n)),
  }),
  'diagram.state_one_start': () => ({
    ...diagram,
    nodes: diagram.nodes.map((n, i) => (i === 1 ? { ...n, shape: 'start' } : n)),
  }),
  'diagram.edge_nodes': () => ({
    ...diagram,
    edges: [...diagram.edges, { from: 'open', to: 'gone', label: null }],
  }),
  'diagram.unique_edges': () => ({ ...diagram, edges: [...diagram.edges, diagram.edges[1]] }),
  'diagram.props_size': () => ({
    ...diagram,
    edges: [...diagram.edges, { from: HUGE, to: 'open', label: null }],
  }),
  'sequence.id_pattern': () => ({
    ...sequence,
    participants: [{ id: 'App', label: 'App' }, sequence.participants[1]],
    messages: [{ from: 'App', to: 'api', label: 'POST /login', style: 'call' }],
  }),
  'sequence.unique_ids': () => ({
    ...sequence,
    participants: [sequence.participants[0], { id: 'app', label: 'API' }],
  }),
  'sequence.message_participants': () => ({
    ...sequence,
    messages: [{ from: 'app', to: 'db', label: 'SELECT', style: 'call' }],
  }),
  'sequence.props_size': () => ({
    ...sequence,
    messages: [{ from: HUGE, to: 'api', label: 'POST /login', style: 'call' }],
  }),
}

const UNREACHABLE = ['flashcards.props_size']

function rulesOf(component: RuledComponent): string[] {
  return VALIDATOR_RULES[component].map((rule) => rule.id)
}

function brokenRules(component: RuledComponent, value: unknown): string[] {
  const checked = VALIDATORS[component](value)
  return checked.ok ? [] : checked.issues.map((issue) => issue.rule)
}

const COMPONENTS = Object.keys(VALIDATOR_RULES) as RuledComponent[]

describe('the rules each corgi validator enforces', () => {
  it('lists every rule the validators check by hand', () => {
    const source = readFileSync(resolve(__dirname, 'shared/catalog.ts'), 'utf8')
    const sites = source.match(/ctx\.addIssue\(/g) ?? []
    expect(COMPONENTS.flatMap(rulesOf)).toHaveLength(sites.length)
  })

  it('has a violation for every rule, except the size cap flashcards cannot reach', () => {
    expect([...Object.keys(VIOLATIONS), ...UNREACHABLE].sort()).toEqual(
      COMPONENTS.flatMap(rulesOf).sort()
    )
  })

  it.each(COMPONENTS)('accepts the valid %s the violations start from', (component) => {
    expect(VALIDATORS[component](BASES[component])).toMatchObject({ ok: true })
  })

  it.each(Object.entries(VIOLATIONS))('%s: its violation fails with that rule', (id, violate) => {
    const component = id.split('.')[0] as RuledComponent
    expect(brokenRules(component, violate())).toContain(id)
  })

  it('flashcards cannot reach the size cap inside their own schema limits', () => {
    const largest = {
      title: 'x'.repeat(120),
      cards: Array.from({ length: MAX_FLASHCARDS }, () => ({
        front: 'x'.repeat(200),
        back: 'x'.repeat(200),
        note: 'x'.repeat(200),
        tag: 'x'.repeat(40),
      })),
    }
    expect(validateFlashcards(largest)).toMatchObject({ ok: true })
    expect(JSON.stringify(largest).length).toBeLessThan(MAX_UI_PROPS_BYTES)
  })

  it('teaches every rule except the size cap, which no model can count', () => {
    const untaught = COMPONENTS.flatMap((component) =>
      VALIDATOR_RULES[component].filter((rule) => rule.teach === null).map((rule) => rule.id)
    )
    expect(untaught.sort()).toEqual(COMPONENTS.map((c) => `${c}.props_size`).sort())
  })
})

const NAMES: Record<RuledComponent, string> = {
  table: 'Table',
  chart: 'Chart',
  diagram: 'Diagram',
  sequence: 'Sequence',
  flashcards: 'Flashcards',
}

function toolsText(component: RuledComponent): string {
  const tool = new RenderSession(ALL).tools.find((spec) => spec.name === `render_${component}`)
  return tool?.description ?? ''
}

function openUIText(component: RuledComponent): string {
  return (
    openUILibraryFormat
      .prompt(ALL)
      .split('\n')
      .find((line) => line.startsWith(`${NAMES[component]}(`)) ?? ''
  )
}

function a2uiText(component: RuledComponent): string {
  return (
    a2uiAgentFormat
      .prompt(ALL)
      .split('\n• ')
      .find((chunk) => chunk.startsWith(`${NAMES[component]}(`)) ?? ''
  )
}

const MODES: { mode: string; offers: RuledComponent[]; text: (c: RuledComponent) => string }[] = [
  { mode: 'Tools', offers: COMPONENTS, text: toolsText },
  { mode: 'OpenUI library', offers: ['diagram', 'sequence', 'flashcards'], text: openUIText },
  { mode: 'A2UI', offers: COMPONENTS, text: a2uiText },
]

const TAUGHT = MODES.flatMap(({ mode, offers, text }) =>
  offers.flatMap((component) =>
    VALIDATOR_RULES[component]
      .filter((rule) => rule.teach !== null)
      .map((rule) => ({ mode, component, rule: rule.id, teach: rule.teach ?? '', text }))
  )
)

describe("each mode's prompt states the rules its validator enforces", () => {
  it.each(MODES)('$mode has a prompt entry for each component it offers', ({ offers, text }) => {
    for (const component of offers) expect(text(component)).not.toBe('')
  })

  it.each(TAUGHT)('$mode $component states $rule', ({ component, teach, text }) => {
    expect(text(component)).toContain(teach)
  })
})
