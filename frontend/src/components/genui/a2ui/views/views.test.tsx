import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import catalog from '@shared-ui/a2ui-agent-catalog.json'
import A2uiSurfaceView from '../A2uiSurfaceView'
import { A2UI_ICONS } from './icons'

type Component = Record<string, unknown>

interface Sample {
  components: Component[]
  dataModel?: Record<string, unknown>
  shows: string[]
}

const text = (id: string, value: string): Component => ({ id, component: 'Text', text: value })
const column = (...children: Component[]): Component[] => [
  { id: 'root', component: 'Column', children: children.map((child) => child.id) },
  ...children,
]

const SAMPLES: Record<string, Sample> = {
  Text: { components: [text('root', 'Hello **there**')], shows: ['there'] },
  Icon: {
    components: column({ id: 'i', component: 'Icon', name: 'star' }, text('t', 'Starred')),
    shows: ['Starred'],
  },
  Row: {
    components: [
      { id: 'root', component: 'Row', children: ['a', 'b'], justify: 'spaceBetween' },
      text('a', 'Left'),
      text('b', 'Right'),
    ],
    shows: ['Left', 'Right'],
  },
  Column: { components: column(text('a', 'Top'), text('b', 'Bottom')), shows: ['Top', 'Bottom'] },
  List: {
    components: [
      { id: 'root', component: 'List', children: { path: '/shops', componentId: 'shop' } },
      { id: 'shop', component: 'Text', text: { '@path': 'name' } },
    ],
    dataModel: { shops: [{ name: 'Menbaka' }, { name: 'Asahi' }] },
    shows: ['Menbaka', 'Asahi'],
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
    shows: ['Tab one', 'Tab two', 'First body'],
  },
  Divider: {
    components: column(text('a', 'Above'), { id: 'd', component: 'Divider' }, text('b', 'Below')),
    shows: ['Above', 'Below'],
  },
  Button: {
    components: column(
      { id: 'b', component: 'Button', child: 'l', action: { event: { name: 'plan_trip' } } },
      text('l', 'Plan my trip')
    ),
    shows: ['Plan my trip'],
  },
  TextField: {
    components: column({
      id: 'f',
      component: 'TextField',
      label: 'Your name',
      value: { '@path': '/form/name' },
    }),
    dataModel: { form: { name: 'Hana' } },
    shows: ['Your name'],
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
      variant: 'multipleSelection',
    }),
    shows: ['Budget', 'Low', 'Moderate'],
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
    shows: ['Sights a day'],
  },
  DateTimeInput: {
    components: column({
      id: 'd',
      component: 'DateTimeInput',
      label: 'Arrival',
      value: '2026-12-24',
      enableDate: true,
    }),
    shows: ['Arrival'],
  },
  Table: {
    components: column({
      id: 't',
      component: 'Table',
      title: 'Rent',
      columns: [{ label: 'City' }, { label: 'Rent' }],
      rows: [{ cells: ['Tokyo', 152000] }],
    }),
    shows: ['City', 'Tokyo'],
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
    shows: ['Spend'],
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
    shows: ['Sign-in'],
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
    shows: ['Token exchange'],
  },
  Flashcards: {
    components: column({
      id: 'f',
      component: 'Flashcards',
      title: 'get',
      cards: [{ front: 'get up', back: 'rise from bed' }],
    }),
    shows: ['get up'],
  },
}

function messages(sample: Sample) {
  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'answer',
        catalogId: catalog.catalogId,
        components: sample.components,
        ...(sample.dataModel && { dataModel: sample.dataModel }),
      },
    },
  ]
}

describe('A2UI views', () => {
  const names = Object.keys(catalog.components).sort()

  it('has a sample for every component in the catalog', () => {
    expect(Object.keys(SAMPLES).sort()).toEqual(names)
  })

  it.each(names)('renders %s with its own view', async (name) => {
    const sample = SAMPLES[name]
    render(
      <A2uiSurfaceView
        messages={messages(sample)}
        version={1}
        interactive
        answered={false}
        onAction={vi.fn()}
        fallback={<p data-testid="ui-fallback">Fallback</p>}
      />
    )
    for (const shown of sample.shows)
      expect((await screen.findAllByText(shown)).length).toBeGreaterThan(0)
    expect(screen.queryByTestId('ui-fallback')).toBeNull()
    expect(document.querySelector(`[data-a2ui="${name}"]`)).not.toBeNull()
  })
})

describe('A2UI corgi components that break a rule', () => {
  it('shows a Diagram that breaks a rule as its notice and outline, and the rest of the surface', async () => {
    render(
      <A2uiSurfaceView
        messages={messages({
          components: column(text('t', 'Before'), {
            id: 'g',
            component: 'Diagram',
            kind: 'flowchart',
            title: 'Dup',
            nodes: [
              { id: 'a', label: 'A' },
              { id: 'a', label: 'B' },
            ],
            edges: [{ from: 'a', to: 'a' }],
          }),
          shows: [],
        })}
        version={1}
        interactive
        answered={false}
        onAction={vi.fn()}
        fallback={<p data-testid="ui-fallback">Fallback</p>}
      />
    )
    expect(await screen.findByText('Before')).toBeInTheDocument()
    const failure = await screen.findByTestId('corgi-failure')
    expect(failure).toHaveTextContent("This diagram couldn't be shown.")
    expect(failure).toHaveTextContent('Dup')
    expect(screen.queryByTestId('ui-fallback')).toBeNull()
  })
})

describe('A2UI Card', () => {
  it('groups its content on a grey panel without a border or shadow inside the surface', async () => {
    render(
      <A2uiSurfaceView
        messages={messages(SAMPLES.Card)}
        version={1}
        interactive
        answered={false}
        onAction={vi.fn()}
        fallback={<p data-testid="ui-fallback">Fallback</p>}
      />
    )
    await screen.findByText('Inside a card')
    const card = document.querySelector('[data-a2ui="Card"]')
    expect(card).toHaveClass('bg-gray-50')
    expect(card?.className).not.toMatch(/(^|\s)(border|shadow[\w-]*)(\s|$)/)
  })
})

describe('A2UI icons', () => {
  it('has an icon for every icon name in the catalog', () => {
    const [names] = (catalog.components.Icon.properties.name as { oneOf: { enum?: string[] }[] })
      .oneOf
    expect(Object.keys(A2UI_ICONS).sort()).toEqual([...(names.enum ?? [])].sort())
  })
})
