import { describe, expect, it } from 'vitest'
import { CORGI_A2UI_AGENT_CATALOG_ID } from '../ui/formats/a2uiAgentCatalog'
import { UnparsedRecordsError, summarize } from './summarize'
import type { EvalRecord, GenuiTurnLine } from './summarize'
import type { StreamItem, UiItem } from '../providers/AIProvider'
import type { OutputMode } from '../ui/outputMode'

function line(overrides: Partial<GenuiTurnLine> = {}): GenuiTurnLine {
  return {
    event: 'genui.turn',
    mode: 'openui',
    requestedMode: 'openui',
    effectiveMode: 'openui',
    steps: 1,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    firstTextMs: null,
    firstUiMs: null,
    totalMs: 0,
    toolRenderCalls: 0,
    toolInvalidCalls: 0,
    blocks: 0,
    rendered: 0,
    fallbacks: 0,
    failureCodes: [],
    overflow: 0,
    nearMissFences: 0,
    ...overrides,
  }
}

const table: UiItem = {
  type: 'ui',
  component: 'table',
  version: 1,
  props: {
    title: 'Rent',
    columns: [{ label: 'City', align: null, format: null }],
    rows: [{ cells: ['Tokyo'] }],
    caption: null,
  },
  fallbackText: 'Rent',
}

const linkedTable: UiItem = {
  ...table,
  props: { ...table.props, rows: [{ cells: ['https://example.com/gloves'] }] },
} as UiItem

const flashcards = {
  type: 'ui',
  component: 'flashcards',
  version: 1,
  props: { title: 'get', cards: [] },
  fallbackText: 'get',
} as unknown as UiItem

function program(source: string): UiItem {
  return { type: 'ui', component: 'openui', version: 1, props: { source }, fallbackText: '' }
}

const kyotoForm = program(
  [
    'root = Card([header, form, table])',
    'header = CardHeader("Kyoto")',
    'form = Form("trip", buttons, [FormControl("Pace", RadioGroup("pace", [RadioItem("Relaxed", "Slow", "relaxed")]))])',
    'buttons = Buttons([Button("Plan", @ToAssistant("Plan my trip"))])',
    'table = Table([Col("Day", ["1"])])',
  ].join('\n')
)

const linkedCard = program(
  'root = Card([TextContent("Shop")], [{title: "Gloves", sourceName: "Rakuten", url: "https://item.rakuten.co.jp/x"}])'
)

function record(
  id: string,
  items: StreamItem[],
  metrics: GenuiTurnLine | null,
  mode: OutputMode = 'openui',
  run = 'r1'
): EvalRecord {
  return { id, mode, run, metrics, items, message: { content: '', parts: [] } }
}

function failed(id: string, metrics: GenuiTurnLine | null): EvalRecord {
  return { ...record(id, [], metrics), error: 'ApiError' }
}

const fixture: EvalRecord[] = [
  record(
    'P01',
    ['Here.', table],
    line({
      blocks: 1,
      rendered: 1,
      inputTokens: 100,
      outputTokens: 10,
      firstUiMs: 500,
      totalMs: 1000,
    })
  ),
  record(
    'P03',
    [{ type: 'notice', kind: 'ui_fallback', text: "Couldn't show this as UI" }, 'src'],
    line({
      blocks: 1,
      fallbacks: 1,
      failureCodes: ['syntax'],
      inputTokens: 200,
      outputTokens: 20,
      totalMs: 2000,
    })
  ),
  record('P04', ['Hi'], line({ steps: 2, inputTokens: 300, outputTokens: 30, totalMs: 3000 })),
]

describe('summarize', () => {
  it('summarizes one table turn, one fallback and one text turn', () => {
    expect(summarize(fixture)).toEqual([
      expect.objectContaining({
        mode: 'openui',
        turns: 3,
        uiTurns: 1,
        componentsPerTurn: 1 / 3,
        distinctKinds: ['table'],
        tableShare: 1,
        fallbacks: 1,
        blocks: 2,
        fallbackRate: 0.5,
        failureCodes: { syntax: 1 },
        invalidCalls: 0,
        medianSteps: 1,
        medianInputTokens: 200,
        medianOutputTokens: 20,
        medianFirstUiMs: 500,
        medianTotalMs: 2000,
        interactiveTurns: 0,
        linkTurns: 0,
        missingMetrics: 0,
      }),
    ])
  })

  it('sums the components that failed inside rendered blocks, reading older lines as none', () => {
    const [summary] = summarize([
      record('P01', [table], line({ blocks: 1, rendered: 1, partialFailures: 2 })),
      record('P02', [table], line({ blocks: 1, rendered: 1 })),
    ])
    expect(summary).toMatchObject({ partialFailures: 2, fallbacks: 0 })
  })

  it('takes the mean of the two middle values for an even count', () => {
    const [summary] = summarize(fixture.slice(0, 2))
    expect(summary.medianInputTokens).toBe(150)
  })

  it('reports null medians and zero shares when nothing was measured', () => {
    const [summary] = summarize([record('P04', ['Hi'], null)])
    expect(summary).toMatchObject({
      turns: 1,
      tableShare: 0,
      fallbackRate: 0,
      medianSteps: null,
      medianFirstUiMs: null,
      missingMetrics: 1,
    })
  })

  it('counts turns whose ui holds an https link, and turns with flashcards as interactive', () => {
    const [summary] = summarize([
      record('P03', [linkedTable], line()),
      record('P10', [flashcards], line()),
    ])
    expect(summary).toMatchObject({ linkTurns: 1, interactiveTurns: 1, uiTurns: 2 })
  })

  it('counts the blocks of an OpenUI program as its components', () => {
    const [summary] = summarize([record('P04', [kyotoForm], line())])
    expect(summary).toMatchObject({
      uiTurns: 1,
      componentsPerTurn: 4,
      distinctKinds: ['Buttons', 'CardHeader', 'Form', 'Table'],
      tableShare: 0.25,
      interactiveTurns: 1,
    })
  })

  it('counts an https link inside an OpenUI program', () => {
    expect(summarize([record('P03', [linkedCard], line())])[0].linkTurns).toBe(1)
  })

  it('counts the components of an A2UI surface and a markdown https link inside it', () => {
    const surface: UiItem = {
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
              components: [
                { id: 'root', component: 'Column', children: ['t', 'p', 'go'] },
                { id: 't', component: 'Text', text: 'See [the guide](https://example.com/kyoto)' },
                { id: 'p', component: 'ChoicePicker', options: [], value: { '@path': '/form/p' } },
                { id: 'go', component: 'Button', child: 'l', action: { event: { name: 'go' } } },
                { id: 'l', component: 'Text', text: 'Go' },
              ],
            },
          },
        ],
      },
      fallbackText: '',
    }
    const [summary] = summarize([record('P04', [surface], line(), 'a2ui')])
    expect(summary).toMatchObject({
      uiTurns: 1,
      componentsPerTurn: 5,
      distinctKinds: ['Button', 'ChoicePicker', 'Column', 'Text'],
      linkTurns: 1,
      interactiveTurns: 1,
    })
  })

  it('does not count an http link', () => {
    const insecure = {
      ...table,
      props: { ...table.props, rows: [{ cells: ['http://example.com'] }] },
    } as UiItem
    expect(summarize([record('P03', [insecure], line())])[0].linkTurns).toBe(0)
  })

  it('breaks the results down by prompt', () => {
    const [summary] = summarize([
      record('P03', [linkedTable], line(), 'openui', 'r1'),
      record('P03', ['text only'], line(), 'openui', 'r2'),
    ])
    expect(summary.byPrompt).toEqual({
      P03: {
        turns: 2,
        errors: 0,
        uiTurns: 1,
        linkTurns: 1,
        interactiveTurns: 0,
        inputTurns: 0,
        kinds: ['table'],
      },
    })
  })

  it('lists modes in the tools, openui, a2ui order', () => {
    const ran = (mode: OutputMode) =>
      record('P01', [], line({ mode, requestedMode: mode, effectiveMode: mode }), mode)
    const modes = summarize([ran('a2ui'), ran('tools'), ran('openui')]).map((s) => s.mode)
    expect(modes).toEqual(['tools', 'openui', 'a2ui'])
  })

  it('groups a turn by the mode that ran and counts it as a mismatch, never as the requested mode', () => {
    const summaries = summarize([
      record(
        'P01',
        [table],
        line({ mode: 'tools', requestedMode: 'openui', effectiveMode: 'tools' })
      ),
      record(
        'P01',
        [table],
        line({ mode: 'tools', requestedMode: 'tools', effectiveMode: 'tools' }),
        'tools'
      ),
    ])
    expect(summaries.map((s) => s.mode)).toEqual(['tools'])
    expect(summaries[0]).toMatchObject({ turns: 2, mismatchedTurns: 1 })
  })

  it('reports no mismatch when the mode ran as requested', () => {
    expect(summarize(fixture)[0].mismatchedTurns).toBe(0)
  })

  it('leaves failed turns out of every rate and median and counts them as errors', () => {
    const withFailure = [
      ...fixture,
      failed('P05', line({ steps: 9, inputTokens: 9000, outputTokens: 900, totalMs: 90000 })),
      failed('P05', null),
    ]
    expect(summarize(withFailure)[0]).toMatchObject({
      turns: 3,
      errors: 2,
      uiTurns: 1,
      componentsPerTurn: 1 / 3,
      blocks: 2,
      medianSteps: 1,
      medianInputTokens: 200,
      medianTotalMs: 2000,
      missingMetrics: 0,
    })
    expect(summarize(withFailure)[0].byPrompt.P05).toEqual({
      turns: 0,
      errors: 2,
      uiTurns: 0,
      linkTurns: 0,
      interactiveTurns: 0,
      inputTurns: 0,
      kinds: [],
    })
  })

  it('reports zero errors for a clean run', () => {
    expect(summarize(fixture)[0].errors).toBe(0)
  })

  const kyotoSurface: UiItem = {
    type: 'ui',
    component: 'a2ui',
    version: 1,
    props: {
      messages: [
        {
          version: '1.0',
          createSurface: {
            surfaceId: 'main',
            catalogId: CORGI_A2UI_AGENT_CATALOG_ID,
            components: [
              {
                id: 'root',
                component: 'Column',
                children: ['title', 'icon', 'card', 'rent', 'go'],
              },
              { id: 'title', component: 'Text', text: 'Kyoto' },
              { id: 'icon', component: 'Icon', name: 'home' },
              { id: 'card', component: 'Card', child: 'name' },
              { id: 'name', component: 'TextField', label: 'Name', value: '' },
              {
                id: 'go',
                component: 'Button',
                child: 'go_label',
                action: { event: { name: 'more', context: {} } },
              },
              { id: 'go_label', component: 'Text', text: 'Tell me more' },
              {
                id: 'rent',
                component: 'Table',
                title: 'Rent',
                columns: [{ label: 'Ward' }],
                rows: [{ cells: ['Sakyo'] }],
              },
            ],
          },
        },
      ],
    },
    fallbackText: 'Kyoto',
  } as unknown as UiItem

  it('counts content kinds per UI answer: the form once, no layout, text or icons, and a Button whose event binds no value as a follow-up', () => {
    const [summary] = summarize([
      record('P04', [kyotoSurface], line({ mode: 'a2ui', effectiveMode: 'a2ui' }), 'a2ui'),
    ])
    expect(summary).toMatchObject({
      medianContentKinds: 2,
      contentTableShare: 1 / 2,
      inputTurns: 1,
      followUpTurns: 1,
    })
    expect(summary.byPrompt.P04).toMatchObject({ inputTurns: 1, interactiveTurns: 1 })
  })

  it('finds OpenUI form inputs inside a Form, and takes the median over UI answers only', () => {
    const [summary] = summarize([
      record('P04', [kyotoForm], line()),
      record('P01', [table], line()),
      record('P01', [table], line()),
      record('P08', ['text only'], line()),
    ])
    expect(summary).toMatchObject({ medianContentKinds: 1, inputTurns: 1 })
    expect(summary.byPrompt.P04.inputTurns).toBe(1)
    expect(summary.byPrompt.P01.inputTurns).toBe(0)
  })

  it('never counts a FollowUpBlock, and reports the turns that hold one', () => {
    const tableWithFollowUps = program(
      [
        'root = Card([table, followUp])',
        'table = Table([Col("Day", ["1"])])',
        'followUp = FollowUpBlock([FollowUpItem("What next?")])',
      ].join('\n')
    )
    const [summary] = summarize([record('P01', [tableWithFollowUps], line())])
    expect(summary).toMatchObject({
      medianContentKinds: 1,
      contentTableShare: 1,
      followUpTurns: 1,
      interactiveTurns: 0,
    })
    expect(summary).not.toHaveProperty('medianContentKindsWithFollowUps')
    expect(summary).not.toHaveProperty('contentTableShareWithFollowUps')
  })

  it('counts a chart that repeats its table as the table, and reports those turns', () => {
    const chart = {
      type: 'ui',
      component: 'bar_chart',
      version: 1,
      props: {
        kind: 'bar',
        title: 'Rent',
        x: { label: 'City', type: 'category', values: ['Tokyo'] },
        series: [{ label: 'Rent', values: [152000] }],
        yLabel: null,
        unit: null,
        stacked: null,
      },
      fallbackText: '',
    } as unknown as UiItem
    const rent = {
      ...table,
      props: { ...table.props, rows: [{ cells: ['Tokyo', 152000] }] },
    } as UiItem
    const [summary] = summarize([
      record('P05', [rent, chart], line({ mode: 'tools', effectiveMode: 'tools' }), 'tools'),
    ])
    expect(summary).toMatchObject({
      medianContentKinds: 1,
      contentTableShare: 1,
      chartRepeatsTableTurns: 1,
    })
  })

  it('reports components it cannot classify and never counts them', () => {
    const video = {
      type: 'ui',
      component: 'video',
      version: 1,
      props: { url: 'https://example.com' },
      fallbackText: '',
    } as unknown as UiItem
    const [summary] = summarize([
      record('P01', [video, video], line({ mode: 'tools', effectiveMode: 'tools' }), 'tools'),
    ])
    expect(summary).toMatchObject({ medianContentKinds: 0, unclassifiedComponents: { video: 1 } })
  })

  it('throws, naming the answer, when an OpenUI program does not parse, instead of scoring it 0', () => {
    const broken = program('root = Card([table])')
    expect(() => summarize([record('P01', [broken], line())])).toThrow(UnparsedRecordsError)
    expect(() => summarize([record('P01', [broken], line())])).toThrow(/P01\.openui\.r1/)
  })

  it('leaves out and counts unparsed answers only when asked to', () => {
    const broken = program('root = Card([table])')
    const [summary] = summarize([record('P01', [broken], line()), record('P02', [table], line())], {
      allowUnparsed: true,
    })
    expect(summary).toMatchObject({
      unparsedUiTurns: 1,
      turns: 1,
      uiTurns: 1,
      medianContentKinds: 1,
    })
  })

  it('keeps a mode whose every UI answer is unparsed, so the left-out count still shows', () => {
    const broken = program('root = Card([table])')
    expect(summarize([record('P01', [broken], line())], { allowUnparsed: true })).toMatchObject([
      { mode: 'openui', turns: 0, uiTurns: 0, unparsedUiTurns: 1, medianContentKinds: null },
    ])
  })

  it('counts an old program whose only errors are argument types, and reports it', () => {
    const old = program(
      [
        'root = Card([form])',
        'form = Form("trip", buttons, [FormControl("Interests", CheckBoxGroup("i", [CheckBoxItem("Temples", "Old wooden halls", "temples")]))])',
        'buttons = Buttons([Button("Plan", @ToAssistant("Plan"))])',
      ].join('\n')
    )
    const [summary] = summarize([record('P04', [old], line())])
    expect(summary).toMatchObject({
      medianContentKinds: 1,
      inputTurns: 1,
      staleArgumentTurns: 1,
      unparsedUiTurns: 0,
    })
  })

  it('reports the median input tokens per step', () => {
    const [summary] = summarize([
      record('P01', ['a'], line({ steps: 2, inputTokens: 300 })),
      record('P02', ['b'], line({ steps: 1, inputTokens: 100 })),
      record('P03', ['c'], line({ steps: 3, inputTokens: 900 })),
    ])
    expect(summary.medianInputTokensPerStep).toBe(150)
  })
})
