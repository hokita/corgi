import { describe, expect, it } from 'vitest'
import { CORGI_A2UI_AGENT_CATALOG_ID } from '../ui/formats/a2uiAgentCatalog'
import catalogDocument from '../ui/shared/a2ui-agent-catalog.json'
import {
  OPENUI_LEGACY_COMPONENTS,
  OPENUI_LIBRARY_COMPONENTS,
} from '../ui/formats/openuiLibraryDefinition'
import type { UiItem } from '../providers/AIProvider'
import type { UnknownUiItem } from './summarize'
import type { TableProps } from '../ui/shared/catalog'
import {
  COMPONENT_ROLES,
  TOOLS_COMPONENTS,
  UnparsedBlockError,
  answerContent,
  cellNumber,
  cellRange,
} from './contentKinds'

function program(...lines: string[]): UiItem {
  return {
    type: 'ui',
    component: 'openui',
    version: 1,
    props: { source: lines.join('\n') },
    fallbackText: '',
  }
}

function surfaceWith(
  model: Record<string, unknown>,
  ...components: Record<string, unknown>[]
): UiItem {
  return {
    type: 'ui',
    component: 'a2ui',
    version: 1,
    props: {
      messages: [
        {
          version: '1.0',
          createSurface: {
            surfaceId: 'answer',
            catalogId: CORGI_A2UI_AGENT_CATALOG_ID,
            components,
            dataModel: model,
          },
        },
      ],
    },
    fallbackText: '',
  }
}

function surface(...components: Record<string, unknown>[]): UiItem {
  return {
    type: 'ui',
    component: 'a2ui',
    version: 1,
    props: {
      messages: [
        {
          version: '1.0',
          createSurface: {
            surfaceId: 'answer',
            catalogId: CORGI_A2UI_AGENT_CATALOG_ID,
            components,
          },
        },
      ],
    },
    fallbackText: '',
  }
}

type TableColumn = TableProps['columns'][number]

interface TableInput extends Omit<TableProps, 'columns'> {
  columns: (Pick<TableColumn, 'label'> & Partial<TableColumn>)[]
}

function tableItem({ columns, ...props }: TableInput): UiItem {
  return {
    type: 'ui',
    component: 'table',
    version: 1,
    props: {
      ...props,
      columns: columns.map((column) => ({ align: null, format: null, ...column })),
    },
    fallbackText: '',
  }
}

const kinds = (...items: UiItem[]) => answerContent(items).kinds

const RENT_TABLE = tableItem({
  title: 'Rent',
  columns: [
    { label: 'City', align: null, format: null },
    { label: '1LDK', align: null, format: 'currency' },
  ],
  rows: [{ cells: ['Tokyo', 152000] }, { cells: ['Osaka', 98000] }],
  caption: null,
})

function rentChart(labels: string[], values: (number | null)[], series = '1LDK'): UiItem {
  return {
    type: 'ui',
    component: 'bar_chart',
    version: 1,
    props: {
      kind: 'bar',
      title: 'Rent',
      x: { label: 'City', type: 'category', values: labels },
      series: [{ label: series, values }],
      yLabel: null,
      unit: null,
      stacked: null,
    },
    fallbackText: '',
  }
}

const submit = {
  id: 'go',
  component: 'Button',
  child: 'go_label',
  action: { event: { name: 'plan', context: { pace: { '@path': '/form/pace' } } } },
}
const label = (id: string) => ({ id, component: 'Text', text: id })

describe('every component of every mode has a role', () => {
  it('classifies each OpenUI library component and each legacy one older answers hold, and nothing else', () => {
    expect(Object.keys(COMPONENT_ROLES.openui).sort()).toEqual(
      [...OPENUI_LIBRARY_COMPONENTS, ...OPENUI_LEGACY_COMPONENTS].sort()
    )
  })

  it('classifies each component of the A2UI agent catalog, and nothing else', () => {
    expect(Object.keys(COMPONENT_ROLES.a2ui).sort()).toEqual(
      Object.keys(catalogDocument.components).sort()
    )
  })

  it('classifies each Tools ui component, and nothing else', () => {
    expect(Object.keys(COMPONENT_ROLES.tools).sort()).toEqual([...TOOLS_COMPONENTS].sort())
    expect([...TOOLS_COMPONENTS].sort()).toEqual([
      'bar_chart',
      'flashcards',
      'flowchart',
      'line_chart',
      'sequence_diagram',
      'state_diagram',
      'table',
    ])
  })

  it('never counts a component it does not know, and reports it', () => {
    const video: UnknownUiItem = {
      type: 'unknown_ui',
      component: 'video',
      props: { url: 'https://example.com' },
    }
    const content = answerContent([RENT_TABLE, video])
    expect(content).toMatchObject({ kinds: ['table'], unclassified: ['video'] })
  })
})

describe('follow-ups never count', () => {
  it('Table + FollowUpBlock = 1', () => {
    const content = answerContent([
      program(
        'root = Card([table, followUp])',
        'table = Table([Col("Day", ["1"])])',
        'followUp = FollowUpBlock([FollowUpItem("What next?")])'
      ),
    ])
    expect(content).toMatchObject({ kinds: ['table'], followUps: true })
  })

  it('Table + Buttons that only ask the assistant = 1', () => {
    const content = answerContent([
      program(
        'root = Card([table, more])',
        'table = Table([Col("Day", ["1"])])',
        'more = Buttons([Button("More?", @ToAssistant("Tell me more"))])'
      ),
    ])
    expect(content).toMatchObject({ kinds: ['table'], followUps: true })
  })

  it('an A2UI Button whose event binds no form value is a follow-up', () => {
    const content = answerContent([
      surface(
        { id: 'root', component: 'Column', children: ['t', 'ask'] },
        {
          id: 't',
          component: 'Table',
          title: 'T',
          columns: [{ label: 'A' }],
          rows: [{ cells: ['x'] }],
        },
        { id: 'ask', component: 'Button', child: 'l', action: { event: { name: 'more' } } },
        label('l')
      ),
    ])
    expect(content).toMatchObject({ kinds: ['table'], followUps: true })
  })
})

describe('a form counts once', () => {
  it('an OpenUI Form with its Buttons = 1', () => {
    const content = answerContent([
      program(
        'root = Card([form])',
        'form = Form("trip", buttons, [FormControl("Pace", RadioGroup("pace", [RadioItem("Relaxed", "relaxed")]))])',
        'buttons = Buttons([Button("Plan", @ToAssistant("Plan my trip"))])'
      ),
    ])
    expect(content).toMatchObject({ kinds: ['form'], instances: ['form'], followUps: false })
  })

  it('A2UI TextField + ChoicePicker + Slider + submit Button = 1', () => {
    const content = answerContent([
      surface(
        { id: 'root', component: 'Column', children: ['name', 'budget', 'pace', 'go'] },
        { id: 'name', component: 'TextField', label: 'Name', value: { '@path': '/form/name' } },
        { id: 'budget', component: 'ChoicePicker', options: [], value: { '@path': '/form/b' } },
        { id: 'pace', component: 'Slider', max: 5, value: { '@path': '/form/pace' } },
        submit,
        label('go_label')
      ),
    ])
    expect(content).toMatchObject({ kinds: ['form'], instances: ['form'], followUps: false })
  })

  it('a form and a table are 2', () => {
    expect(
      kinds(
        program(
          'root = Card([form, table])',
          'form = Form("trip", buttons, [FormControl("Name", Input("name"))])',
          'buttons = Buttons([Button("Go", @ToAssistant("Go"))])',
          'table = Table([Col("Day", ["1"])])'
        )
      )
    ).toEqual(['form', 'table'])
  })
})

describe('containers, lists and links', () => {
  it('Tabs holding one Table = 1, in OpenUI and A2UI', () => {
    expect(
      kinds(
        program(
          'root = Card([tabs])',
          'tabs = Tabs([TabItem("a", "A", [Table([Col("Day", ["1"])])])])'
        )
      )
    ).toEqual(['table'])
    expect(
      kinds(
        surface(
          { id: 'root', component: 'Tabs', tabs: [{ title: 'A', child: 't' }] },
          {
            id: 't',
            component: 'Table',
            title: 'T',
            columns: [{ label: 'A' }],
            rows: [{ cells: ['x'] }],
          }
        )
      )
    ).toEqual(['table'])
  })

  it('an A2UI List of Cards = 1, the same as an OpenUI ListBlock', () => {
    expect(
      kinds(
        surface(
          { id: 'root', component: 'List', children: ['a', 'b'] },
          { id: 'a', component: 'Card', child: 'ta' },
          { id: 'b', component: 'Card', child: 'tb' },
          label('ta'),
          label('tb')
        )
      )
    ).toEqual(['list'])
    expect(
      kinds(program('root = Card([ListBlock([ListItem("Shop"), ListItem("Cafe")])])'))
    ).toEqual(['list'])
  })

  it('a link button inside a list adds nothing', () => {
    const content = answerContent([
      surface(
        { id: 'root', component: 'List', children: ['card'] },
        { id: 'card', component: 'Card', child: 'open' },
        {
          id: 'open',
          component: 'Button',
          child: 'l',
          action: { functionCall: { '@call': 'openUrl', args: { url: 'https://example.com' } } },
        },
        label('l')
      ),
    ])
    expect(content).toMatchObject({ kinds: ['list'], followUps: false })
  })

  it('an OpenUI bar chart and line chart are one kind', () => {
    expect(
      kinds(
        program(
          'root = Card([bar, line])',
          'bar = BarChart(["2024", "2025"], [Series("Sales", [1, 2])])',
          'line = LineChart(["2024", "2025"], [Series("Cost", [3, 4])])'
        )
      )
    ).toEqual(['chart'])
  })
})

describe('a chart that only repeats a table counts as the table', () => {
  it('Tools: a bar chart of the table rows = 1', () => {
    const content = answerContent([RENT_TABLE, rentChart(['Tokyo', 'Osaka'], [152000, 98000])])
    expect(content).toMatchObject({
      kinds: ['table'],
      instances: ['table', 'table'],
      chartRepeatsTable: true,
    })
  })

  it('Tools: a chart with one point the table lacks = 2', () => {
    const content = answerContent([
      RENT_TABLE,
      rentChart(['Tokyo', 'Osaka', 'Nagoya'], [152000, 98000, 80000]),
    ])
    expect(content).toMatchObject({ kinds: ['chart', 'table'], chartRepeatsTable: false })
  })

  it('Tools: a chart with the right labels but other numbers = 2', () => {
    expect(kinds(RENT_TABLE, rentChart(['Tokyo', 'Osaka'], [160000, 98000]))).toEqual([
      'chart',
      'table',
    ])
  })

  it('OpenUI: a table of formatted strings and a chart of the same numbers = 1', () => {
    expect(
      kinds(
        program(
          'root = Card([table, chart])',
          'table = Table([Col("City", ["Tokyo", "Osaka"]), Col("Rent", ["¥152,000", "¥98,000"])])',
          'chart = BarChart(["tokyo", " Osaka "], [Series("Rent", [152000, 98000])])'
        )
      )
    ).toEqual(['table'])
  })

  it('OpenUI: a pie chart of the table rows = 1', () => {
    expect(
      kinds(
        program(
          'root = Card([table, pie])',
          'table = Table([Col("Item", ["Rent", "Food"]), Col("Share", ["60%", "40%"])])',
          'pie = PieChart(["Rent", "Food"], [60, 40])'
        )
      )
    ).toEqual(['table'])
  })

  it('A2UI: a chart of a transposed table (series are rows) = 1', () => {
    expect(
      kinds(
        surface(
          { id: 'root', component: 'Column', children: ['t', 'c'] },
          {
            id: 't',
            component: 'Table',
            title: 'Rent',
            columns: [{ label: 'City' }, { label: '1LDK' }, { label: '2LDK' }],
            rows: [{ cells: ['Tokyo', 152000, 230000] }],
          },
          {
            id: 'c',
            component: 'Chart',
            kind: 'bar',
            title: 'Tokyo',
            x: { label: 'Size', type: 'category', values: ['1LDK', '2LDK'] },
            series: [{ label: 'Tokyo', values: [152000, 230000] }],
          }
        )
      )
    ).toEqual(['table'])
  })

  it('matches a short chart label to a longer row label', () => {
    const table = tableItem({
      title: 'Rent',
      columns: [{ label: 'City' }, { label: '1LDK' }],
      rows: [{ cells: ['Tokyo (23 Wards)', 152000] }, { cells: ['Osaka City', 98000] }],
      caption: null,
    })
    expect(kinds(table, rentChart(['Tokyo', 'Osaka'], [152000, 98000]))).toEqual(['table'])
  })

  it('matches a chart in millions to the table in units, with one scale for the chart', () => {
    const table = tableItem({
      title: 'Visitors',
      columns: [{ label: 'Year' }, { label: 'Visitors' }],
      rows: [{ cells: ['2018', '31,191,856'] }, { cells: ['2019', '31,882,049'] }],
      caption: null,
    })
    expect(kinds(table, rentChart(['2018', '2019'], [31.19, 31.88], 'Visitors (M)'))).toEqual([
      'table',
    ])
    expect(kinds(table, rentChart(['2018', '2019'], [31.19, 31882049], 'Visitors'))).toEqual([
      'chart',
      'table',
    ])
  })

  it('allows the rounding a chart value shows, and no more', () => {
    const table = tableItem({
      title: 'Visitors',
      columns: [{ label: 'Year' }, { label: 'Visitors' }],
      rows: [{ cells: ['2019', '31,882,049'] }, { cells: ['2021', '245,862'] }],
      caption: null,
    })
    expect(kinds(table, rentChart(['2019', '2021'], [31.88, 0.25], 'Visitors (M)'))).toEqual([
      'table',
    ])
    expect(kinds(table, rentChart(['2019', '2021'], [31.9, 0.3], 'Visitors (M)'))).toEqual([
      'chart',
      'table',
    ])
  })

  it('matches a chart value inside a range the table gives', () => {
    const table = tableItem({
      title: 'Rent',
      columns: [{ label: 'City' }, { label: '1LDK' }],
      rows: [
        { cells: ['Tokyo', '¥130,000 – ¥190,000'] },
        { cells: ['Osaka', '¥90,000 to ¥105,000'] },
      ],
      caption: null,
    })
    expect(kinds(table, rentChart(['Tokyo', 'Osaka'], [160000, 97500]))).toEqual(['table'])
    expect(kinds(table, rentChart(['Tokyo', 'Osaka'], [160000, 120000]))).toEqual([
      'chart',
      'table',
    ])
  })

  it('matches a series to one row of a transposed table, whatever the series is called', () => {
    const specs = tableItem({
      title: 'Phones',
      columns: [{ label: 'Feature' }, { label: 'iPhone 17' }, { label: 'Pixel 10' }],
      rows: [
        { cells: ['Main camera', '48 MP', '48 MP'] },
        { cells: ['Battery', '3,692 mAh', '4,970 mAh'] },
      ],
      caption: null,
    })
    expect(kinds(specs, rentChart(['iPhone 17', 'Pixel 10'], [3692, 4970], 'Capacity'))).toEqual([
      'table',
    ])
    expect(kinds(specs, rentChart(['iPhone 17', 'Pixel 10'], [48, 4970], 'Mixed'))).toEqual([
      'chart',
      'table',
    ])
  })

  it('takes the precision of a value in scientific notation from its exponent too', () => {
    const table = tableItem({
      title: 'T',
      columns: [{ label: 'Item' }, { label: 'Value' }],
      rows: [{ cells: ['A', 123] }, { cells: ['B', 98765] }],
      caption: null,
    })
    expect(kinds(table, rentChart(['A', 'B'], [1e-7, 2e-7], 'Value'))).toEqual(['chart', 'table'])
    const tiny = tableItem({
      title: 'T',
      columns: [{ label: 'Item' }, { label: 'Value' }],
      rows: [{ cells: ['A', '0.00000015'] }, { cells: ['B', '0.00000025'] }],
      caption: null,
    })
    expect(kinds(tiny, rentChart(['A', 'B'], [1.5e-7, 2.5e-7], 'Value'))).toEqual(['table'])
  })

  it('does not take a value 2% away as the same number', () => {
    expect(kinds(RENT_TABLE, rentChart(['Tokyo', 'Osaka'], [155040, 98000]))).toEqual([
      'chart',
      'table',
    ])
  })

  it('a chart of a trend the table does not hold = 2', () => {
    expect(kinds(RENT_TABLE, rentChart(['2023', '2024'], [140000, 152000], 'Tokyo'))).toEqual([
      'chart',
      'table',
    ])
  })

  it('a chart with no values is its own kind', () => {
    expect(kinds(RENT_TABLE, rentChart(['Tokyo', 'Osaka'], [null, null]))).toEqual([
      'chart',
      'table',
    ])
  })
})

describe('cellNumber', () => {
  it.each([
    [152000, 152000],
    ['152000', 152000],
    ['¥152,000', 152000],
    ['45%', 45],
    ['-1.5 kg', -1.5],
    [' 98,000 JPY ', 98000],
  ])('reads %j as %d', (value, expected) => {
    expect(cellNumber(value)).toBe(expected)
  })

  it.each(['3–4 sights', 'Tokyo', '', '1.2.3', null, true, '12 of 20'])(
    'reads %j as no number',
    (value) => {
      expect(cellNumber(value)).toBeUndefined()
    }
  )
})

describe('OpenUI programs that do not parse', () => {
  it('throws on a program with an unresolved reference, never scoring it 0', () => {
    expect(() => answerContent([program('root = Card([table])')])).toThrow(UnparsedBlockError)
  })

  it('throws on a program that does not parse at all', () => {
    expect(() => answerContent([program('root = Card([')])).toThrow(UnparsedBlockError)
  })

  it('counts a program whose only errors are argument types from an older signature, and says so', () => {
    const content = answerContent([
      program(
        'root = Card([form])',
        'form = Form("trip", buttons, [FormControl("Interests", CheckBoxGroup("i", [CheckBoxItem("Temples", "Old wooden halls", "temples")]))])',
        'buttons = Buttons([Button("Plan", @ToAssistant("Plan"))])'
      ),
    ])
    expect(content).toMatchObject({ kinds: ['form'], staleArguments: true })
  })
})

describe('cellRange', () => {
  it.each([
    ['-10 to 5', [-10, 5]],
    ['-10 – -5', [-10, -5]],
    ['10 to -5', [-5, 10]],
    ['10-20', [10, 20]],
    ['¥80,000 – ¥110,000', [80000, 110000]],
    ['-$5', [-5, -5]],
    ['$-5', [-5, -5]],
    ['-1.5 kg', [-1.5, -1.5]],
    ['−10 to 5', [-10, 5]],
    ['−3.5 – −1.25', [-3.5, -1.25]],
    ['-2.5 to 4.5', [-2.5, 4.5]],
    ['0.5–1.5', [0.5, 1.5]],
    ['-4 — 2', [-4, 2]],
    ['-.5 kg', [-0.5, -0.5]],
    ['-.5 to .5', [-0.5, 0.5]],
    ['1e-7', [1e-7, 1e-7]],
    ['152,000', [152000, 152000]],
    [98000, [98000, 98000]],
  ])('reads %j as %j', (value, expected) => {
    expect(cellRange(value)).toEqual(expected)
  })

  it.each(['10 -5', '1 2', 'A-10 to 5x', '-10--5', '-10 -– -5', '1.2.3 to 4'])(
    'reads %j as no number or range',
    (value) => {
      expect(cellRange(value)).toBeUndefined()
    }
  )

  it('takes a negative chart value inside a negative range as the same number', () => {
    const table = tableItem({
      title: 'Temperature',
      columns: [{ label: 'City' }, { label: 'January' }],
      rows: [{ cells: ['Sapporo', '-10 – -5'] }, { cells: ['Tokyo', '2 to 10'] }],
      caption: null,
    })
    expect(kinds(table, rentChart(['Sapporo', 'Tokyo'], [-7, 6], 'January'))).toEqual(['table'])
    expect(kinds(table, rentChart(['Sapporo', 'Tokyo'], [7, 6], 'January'))).toEqual([
      'chart',
      'table',
    ])
  })
})

describe('only what renders counts', () => {
  const table = {
    id: 't',
    component: 'Table',
    title: 'T',
    columns: [{ label: 'A' }],
    rows: [{ cells: ['x'] }],
  }

  it('a List whose template is bound to an empty array counts no template', () => {
    const content = answerContent([
      surfaceWith(
        { items: [] },
        { id: 'root', component: 'List', children: { path: '/items', componentId: 't' } },
        table
      ),
    ])
    expect(content).toMatchObject({ kinds: ['list'], instances: ['list'] })
  })

  it('a template counts once for each item of its bound array', () => {
    const content = answerContent([
      surfaceWith(
        { items: [{}, {}] },
        { id: 'root', component: 'List', children: { path: '/items', componentId: 't' } },
        table
      ),
    ])
    expect(content).toMatchObject({
      kinds: ['list', 'table'],
      instances: ['list', 'table', 'table'],
    })
  })

  it('an A2UI surface with an unreachable Table never renders, so it is unparsed, never counted', () => {
    expect(() =>
      answerContent([
        surface({ id: 'root', component: 'Column', children: ['x'] }, label('x'), table),
      ])
    ).toThrow(UnparsedBlockError)
  })

  it('an OpenUI statement that root never reaches does not count', () => {
    expect(
      kinds(
        program(
          'root = Card([TextContent("Hi"), ListBlock([ListItem("Shop")])])',
          'spare = Table([Col("Day", ["1"])])'
        )
      )
    ).toEqual(['list'])
  })
})
