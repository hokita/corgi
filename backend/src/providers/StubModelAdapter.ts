import type { ModelAdapter, StepEvent, StepRequest } from '../core/model'
import { STUB_WIDE_TABLE, WIDE_TABLE_PREFIX } from './stubWideTable'
import { CORGI_A2UI_CATALOG_ID } from '../ui/formats/a2ui'
import {
  chartFallbackText,
  diagramFallbackText,
  flashcardsFallbackText,
  sequenceFallbackText,
  tableFallbackText,
} from '../ui/shared/catalog'
import type {
  ChartProps,
  DiagramProps,
  FlashcardsProps,
  SequenceProps,
  TableProps,
} from '../ui/shared/catalog'

const SLOW_PREFIX = '/slow'
const SEARCH_PREFIX = '/search'
const TRUNCATE_PREFIX = '/truncate'
const MULTI_PREFIX = '/multi'
const LOOP_PREFIX = '/loop'
const STALL_PREFIX = '/stall'
const THINK_PREFIX = '/think'
const GROUNDED_PREFIX = '/grounded'
const GROUNDED_CHART_PREFIX = '/grounded-chart'
const TABLE_PREFIX = '/table'
const CHART_PREFIX = '/chart'
const PONDER_PREFIX = '/ponder'
const MUSE_PREFIX = '/muse'
const DIAGRAM_PREFIX = '/diagram'
const STATE_PREFIX = '/state'
const SEQUENCE_PREFIX = '/sequence'
const QUIZ_PREFIX = '/quiz'
const FLASHCARDS_PREFIX = '/flashcards'
const OPENUI_LIBRARY_PREFIX = '/openui-'
const OPENUI_LIBRARY_MARK = 'root = Card('
const A2UI_AGENT_PREFIX = '/a2ui-'
const A2UI_AGENT_MARK = '# A2UI Express DSL Output Contract'
const A2UI_AGENT_BLOCKS: Record<string, string> = {
  '/a2ui-form': [
    'surface("answer")',
    '$/form/budget = ["moderate"]',
    '$/form/name = ""',
    '$/form/cheap = false',
    '$/form/pace = 3',
    'root = Column([intro, budget, name, cheap, pace, go])',
    'intro = Text("**A few questions first.** [Kyoto guide](https://example.com/kyoto)")',
    'budget = ChoicePicker("Budget", _, [{label: "Low", value: "low"}, {label: "Moderate", value: "moderate"}, {label: "High", value: "high"}], $/form/budget)',
    'name = TextField("Your name", $/form/name, "Optional")',
    'cheap = CheckBox("Prefer free sights", $/form/cheap)',
    'pace = Slider("Sights a day", 1, 6, $/form/pace)',
    'go = Button(Text("Plan my trip"), "primary", Event("plan_trip", {budget: $/form/budget, name: $/form/name, cheap: $/form/cheap, pace: $/form/pace}, userMessage="Plan my trip"))',
  ].join('\n'),
  '/a2ui-tabs': [
    'surface("answer")',
    'root = Tabs([{title: "Overview", child: overview}, {title: "Costs", child: costs}])',
    'overview = Card(Column([Row([Icon("home"), Text("**Living in Osaka**")]), Divider(), Text("Cheaper rent than Tokyo and a short train ride to Kyoto.")]))',
    'costs = Table(title="Monthly costs", columns=[{label: "Item"}, {label: "JPY", format: "currency"}], rows=[{cells: ["Rent", 98000]}, {cells: ["Food", 52000]}])',
  ].join('\n'),
}
const OPENUI_LIBRARY_BLOCKS: Record<string, string> = {
  '/openui-card': [
    'root = Card([header, steps, details])',
    'header = CardHeader("Set up a Python virtual environment", "On a Mac, in three steps")',
    'steps = Steps([s1, s2, s3])',
    's1 = StepsItem("Create it", "Run python3 -m venv .venv in your project folder.")',
    's2 = StepsItem("Activate it", "Run source .venv/bin/activate.")',
    's3 = StepsItem("Install requests", "Run pip install requests.")',
    'details = Accordion([AccordionItem("why", "Why a virtual environment?", [why])])',
    'why = TextContent("It keeps each project\'s packages apart from the system Python.")',
  ].join('\n'),
  '/openui-form': [
    'root = Card([header, form])',
    'header = CardHeader("A few questions first")',
    'form = Form("trip", buttons, [budget, pace])',
    'budget = FormControl("Budget", RadioGroup("budget", [RadioItem("Low", "Hostels and street food", "low"), RadioItem("Moderate", "Hotels and local dining", "moderate")]))',
    'pace = FormControl("Pace", RadioGroup("pace", [RadioItem("Relaxed", "2-3 sights a day", "relaxed"), RadioItem("Packed", "As much as possible", "packed")]))',
    'buttons = Buttons([Button("Plan my trip", @ToAssistant("Plan my trip"), "primary")])',
  ].join('\n'),
  '/openui-image': 'root = Card([Image("Kyoto", "https://example.com/kyoto.png")])',
}
const PONDER_DELAY_MS = 1500
const MUSE_DELAY_MS = 1000
const STUB_CHART: ChartProps = {
  kind: 'line',
  title: 'Average monthly rent, one-bedroom',
  x: { label: 'Year', type: 'time', values: [2022, 2023, 2024, 2025, 2026] },
  series: [
    { label: 'Tokyo', values: [128000, 134000, 141000, 146000, 152000] },
    { label: 'Osaka', values: [86000, 88000, null, 94000, 98000] },
  ],
  yLabel: 'Monthly rent',
  unit: 'JPY',
  stacked: null,
}
const STUB_TABLE: TableProps = {
  title: 'Average monthly rent, one-bedroom',
  columns: [
    { label: 'City', align: null, format: null },
    { label: 'Rent (JPY)', align: null, format: 'currency' },
    { label: 'Change', align: null, format: 'percent' },
  ],
  rows: [
    { cells: ['Tokyo', 152000, 4.5] },
    { cells: ['Yokohama', 118000, 3.1] },
    { cells: ['Osaka', 98000, 2.8] },
    { cells: ['Nagoya', 86000, 1.9] },
    { cells: ['Fukuoka', 79000, 3.6] },
    { cells: ['Sapporo', 68000, null] },
  ],
  caption: 'Year-on-year change; Sapporo has no data for last year.',
}
const OPENUI_FENCE = '```openui-lang'
const A2UI_FENCE = '```a2ui'
const OPENUI_TABLE =
  'root = Stack([Table("Average monthly rent, one-bedroom", [{label: "City"}, {label: "Rent (JPY)", format: "currency"}, {label: "Change", format: "percent"}], ' +
  '[{cells: ["Tokyo", 152000, 4.5]}, {cells: ["Yokohama", 118000, 3.1]}, {cells: ["Osaka", 98000, 2.8]}, {cells: ["Nagoya", 86000, 1.9]}, {cells: ["Fukuoka", 79000, 3.6]}, {cells: ["Sapporo", 68000, null]}], ' +
  '"Year-on-year change; Sapporo has no data for last year.")])'
const OPENUI_BROKEN_TABLE =
  'root = Stack([Table("Average monthly rent", [{label: "City"}], [{cells: ["Tokyo"]}]'
const OPENUI_HTML_TABLE =
  'root = Stack([Table("Payload", [{label: "Text"}, {label: "N", format: "number"}], [{cells: ["<img src=x onerror=alert(1)>", 1]}])])'
interface TextModeTables {
  tag: string
  table: string
  broken: string
  html: string
}
const OPENUI_TABLES: TextModeTables = {
  tag: 'openui-lang',
  table: OPENUI_TABLE,
  broken: OPENUI_BROKEN_TABLE,
  html: OPENUI_HTML_TABLE,
}
function a2uiSurface(table: Record<string, unknown>): string {
  return JSON.stringify([
    { version: '1.0', createSurface: { surfaceId: 'answer', catalogId: CORGI_A2UI_CATALOG_ID } },
    {
      version: '1.0',
      updateComponents: {
        surfaceId: 'answer',
        components: [
          { id: 'root', component: 'Column', children: ['rent'] },
          { id: 'rent', component: 'Table', ...table },
        ],
      },
    },
  ])
}
const STUB_FLOWCHART: DiagramProps = {
  kind: 'flowchart',
  title: 'When corgi may draw a chart',
  direction: null,
  nodes: [
    { id: 'called', label: 'render_chart is called', shape: 'start', tone: null },
    { id: 'searched', label: 'Search or data tool ran this turn?', shape: 'decision', tone: null },
    { id: 'number', label: 'User wrote a number?', shape: 'decision', tone: null },
    { id: 'validate', label: 'Validate props', shape: 'step', tone: null },
    { id: 'refuse', label: 'Refuse with a tool error', shape: 'end', tone: 'bad' },
    { id: 'valid', label: 'Valid?', shape: 'decision', tone: null },
    { id: 'show', label: 'Show the chart', shape: 'end', tone: 'good' },
    { id: 'retry', label: 'Ask the model to fix it', shape: 'step', tone: 'warn' },
  ],
  edges: [
    { from: 'called', to: 'searched', label: null },
    { from: 'searched', to: 'validate', label: 'yes' },
    { from: 'searched', to: 'number', label: 'no' },
    { from: 'number', to: 'validate', label: 'yes' },
    { from: 'number', to: 'refuse', label: 'no' },
    { from: 'validate', to: 'valid', label: null },
    { from: 'valid', to: 'show', label: 'yes' },
    { from: 'valid', to: 'retry', label: 'no' },
    { from: 'retry', to: 'validate', label: 'once' },
  ],
  caption: 'Charts only use numbers fetched this turn or written by the user.',
}
const STUB_STATES: DiagramProps = {
  kind: 'state',
  title: 'Reply stream states',
  direction: null,
  nodes: [
    { id: 'start', label: 'Start', shape: 'start', tone: null },
    { id: 'idle', label: 'Idle', shape: 'state', tone: null },
    { id: 'streaming', label: 'Streaming', shape: 'state', tone: null },
    { id: 'complete', label: 'Complete', shape: 'state', tone: 'good' },
    { id: 'interrupted', label: 'Interrupted', shape: 'state', tone: 'warn' },
    { id: 'error', label: 'Error', shape: 'state', tone: 'bad' },
    { id: 'end', label: 'End', shape: 'end', tone: null },
  ],
  edges: [
    { from: 'start', to: 'idle', label: null },
    { from: 'idle', to: 'streaming', label: 'send' },
    { from: 'streaming', to: 'streaming', label: 'part.delta' },
    { from: 'streaming', to: 'complete', label: 'message.end' },
    { from: 'streaming', to: 'interrupted', label: 'Stop' },
    { from: 'streaming', to: 'error', label: 'error' },
    { from: 'interrupted', to: 'idle', label: 'refetch' },
    { from: 'complete', to: 'end', label: null },
  ],
  caption: null,
}
const STUB_SEQUENCE: SequenceProps = {
  title: 'How a reply is streamed',
  participants: [
    { id: 'browser', label: 'Browser' },
    { id: 'backend', label: 'Backend' },
    { id: 'gemini', label: 'Gemini' },
    { id: 'firestore', label: 'Firestore' },
  ],
  messages: [
    { from: 'browser', to: 'backend', label: 'POST message', style: 'call' },
    { from: 'backend', to: 'firestore', label: 'save user message', style: 'call' },
    { from: 'backend', to: 'gemini', label: 'streamStep', style: 'call' },
    { from: 'gemini', to: 'backend', label: 'text / tool calls', style: 'reply' },
    { from: 'backend', to: 'backend', label: 'validate render call', style: 'call' },
    { from: 'backend', to: 'browser', label: 'part.delta (SSE)', style: 'reply' },
    { from: 'backend', to: 'firestore', label: 'save parts', style: 'call' },
    { from: 'backend', to: 'browser', label: 'message.end', style: 'reply' },
    { from: 'browser', to: 'backend', label: 'Stop aborts both streams', style: 'note' },
  ],
  caption: null,
}
const STUB_DECK: FlashcardsProps = {
  title: "This week's mistakes",
  cards: [
    {
      front: "I'm looking forward to ___ you on Friday.",
      back: 'seeing',
      note: 'You wrote: "looking forward to see you" · Dec 11',
      tag: 'verb form',
    },
    {
      front: 'She is ___ honest person.',
      back: 'an',
      note: 'You wrote: "a honest person" · Dec 12',
      tag: 'article',
    },
    {
      front: "I'm good ___ cooking.",
      back: 'at',
      note: 'You wrote: "good in cooking" · Dec 14',
      tag: 'preposition',
    },
  ],
}
const STUB_SEARCH_SUGGESTIONS =
  '<style>.container{align-items:center;border-radius:8px;display:flex;font-family:Roboto,Arial,sans-serif;' +
  'font-size:14px;line-height:20px;padding:8px 12px;background-color:#fafafa;box-shadow:0 0 0 1px #0000000f}' +
  '.headline{color:#4285f4;font-weight:bold;margin-right:4px}' +
  '.carousel{overflow:auto;scrollbar-width:none;white-space:nowrap}' +
  '.chip{display:inline-block;border:solid 1px #d2d2d2;border-radius:16px;padding:5px 16px;margin:0 4px;' +
  'background-color:#fff;color:#5e5e5e;text-decoration:none}' +
  '@media (prefers-color-scheme: dark){.container{background-color:#1f1f1f}.chip{background-color:#2c2c2c;color:#fff}}</style>' +
  '<div class="container"><div class="headline">Google</div><div class="carousel">' +
  '<a class="chip" href="https://www.google.com/search?q=tokyo+rent+2026">tokyo rent 2026</a>' +
  '<a class="chip" href="https://www.google.com/search?q=osaka+rent+2026">osaka rent 2026</a></div></div>'
const SEARCH_DELAY_MS = 600
const SLOW_CHUNKS = 50
const SLOW_CHUNK_DELAY_MS = 200

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

const A2UI_TABLES: TextModeTables = {
  tag: 'a2ui',
  table: a2uiSurface({ ...STUB_TABLE }),
  broken: a2uiSurface({ ...STUB_TABLE }).slice(0, -3),
  html: a2uiSurface({
    title: 'Payload',
    columns: [
      { label: 'Text', align: null, format: null },
      { label: 'N', align: null, format: 'number' },
    ],
    rows: [{ cells: ['<img src=x onerror=alert(1)>', 1] }],
    caption: null,
  }),
}

export class StubModelAdapter implements ModelAdapter {
  readonly name = 'stub'

  async *streamStep(req: StepRequest): AsyncIterable<StepEvent> {
    if (req.userMessage.startsWith(A2UI_AGENT_PREFIX)) {
      yield* this.a2uiAgentReply(req)
      return
    }
    if (req.userMessage.startsWith(OPENUI_LIBRARY_PREFIX)) {
      yield* this.openUILibraryReply(req)
      return
    }
    if (req.userMessage.startsWith(SLOW_PREFIX)) {
      yield* this.slowReply(req.signal)
      return
    }
    if (req.userMessage.startsWith(SEARCH_PREFIX)) {
      yield { type: 'builtin_tool', tool: 'web_search', phase: 'start', callId: 'stub-search' }
      await delay(SEARCH_DELAY_MS)
      yield { type: 'builtin_tool', tool: 'web_search', phase: 'end', callId: 'stub-search' }
      yield { type: 'text.delta', text: 'Here is what I found on the web.' }
      yield this.end()
      return
    }
    if (req.userMessage.startsWith(MULTI_PREFIX)) {
      yield* this.multiStep(req.previousSteps.length)
      return
    }
    if (req.userMessage.startsWith(LOOP_PREFIX)) {
      yield this.mistakesCall(req.previousSteps.length)
      yield this.end('tool_calls')
      return
    }
    if (req.userMessage.startsWith(STALL_PREFIX)) {
      yield { type: 'text.delta', text: 'Working on it' }
      await new Promise<void>((resolve) =>
        req.signal.addEventListener('abort', () => resolve(), { once: true })
      )
      return
    }
    if (req.userMessage.startsWith(MUSE_PREFIX)) {
      yield* this.museReply(req.previousSteps.length)
      return
    }
    if (req.userMessage.startsWith(PONDER_PREFIX)) {
      yield* this.ponderReply(req.previousSteps.length)
      return
    }
    if (req.userMessage.startsWith(DIAGRAM_PREFIX)) {
      yield* this.diagramReply(req, STUB_FLOWCHART, 'Here is the flow.', 'Charts need data first.')
      return
    }
    if (req.userMessage.startsWith(STATE_PREFIX)) {
      yield* this.diagramReply(
        req,
        STUB_STATES,
        'Here are the states.',
        'An interrupted reply is saved and refetched.'
      )
      return
    }
    if (req.userMessage.startsWith(QUIZ_PREFIX)) {
      yield* this.quizReply(req)
      return
    }
    if (req.userMessage.startsWith(FLASHCARDS_PREFIX)) {
      if (req.previousSteps.length === 0) {
        yield {
          type: 'tool_call',
          call: { callId: 'stub-cards', name: 'render_flashcards', args: STUB_DECK },
        }
        yield this.end('tool_calls')
        return
      }
      yield { type: 'text.delta', text: 'I need your saved mistakes or notes to make flashcards.' }
      yield this.end()
      return
    }
    if (req.userMessage.startsWith(SEQUENCE_PREFIX)) {
      yield* this.sequenceReply(req)
      return
    }
    if (req.userMessage.startsWith(CHART_PREFIX)) {
      yield* this.chartReply(req)
      return
    }
    if (req.userMessage.startsWith(WIDE_TABLE_PREFIX)) {
      yield* this.wideTableReply(req)
      return
    }
    if (req.userMessage.startsWith(TABLE_PREFIX)) {
      yield* this.tableReply(req)
      return
    }
    if (req.userMessage.startsWith(THINK_PREFIX)) {
      if (req.reasoning?.summaries) {
        yield { type: 'reasoning.delta', text: '**Weighing the question** I compare the options ' }
        yield { type: 'reasoning.delta', text: 'and pick the clearest explanation.' }
      }
      yield { type: 'text.delta', text: 'Here is my considered answer.' }
      yield this.end()
      return
    }
    if (req.userMessage.startsWith(GROUNDED_CHART_PREFIX)) {
      yield* this.groundedChartReply(req)
      return
    }
    if (req.userMessage.startsWith(GROUNDED_PREFIX)) {
      yield* this.groundedAnswer()
      yield this.end()
      return
    }
    if (req.userMessage.startsWith(TRUNCATE_PREFIX)) {
      yield { type: 'text.delta', text: 'This reply was cut short' }
      yield this.end('max_tokens')
      return
    }
    yield { type: 'text.delta', text: 'This ' }
    yield { type: 'text.delta', text: 'is a stub reply.' }
    yield this.end()
  }

  async generateStructured(): Promise<unknown> {
    return { suggestions: [] }
  }

  private async *multiStep(step: number): AsyncIterable<StepEvent> {
    if (step === 0) {
      yield { type: 'text.delta', text: 'Let me check your saved mistakes.' }
      yield this.mistakesCall(step)
      yield this.end('tool_calls')
      return
    }
    yield { type: 'text.delta', text: ' Here is the follow-up answer.' }
    yield this.end()
  }

  private async *chartReply(req: StepRequest): AsyncIterable<StepEvent> {
    if (!req.tools.some((tool) => tool.name === 'render_chart')) {
      yield { type: 'text.delta', text: `Here are the rents.\n\n${chartFallbackText(STUB_CHART)}` }
      yield this.end()
      return
    }
    const previous = req.previousSteps.flatMap((step) => step.results)
    if (previous.length === 0) {
      yield { type: 'text.delta', text: 'Here is how rents changed.' }
      yield {
        type: 'tool_call',
        call: { callId: 'stub-chart', name: 'render_chart', args: STUB_CHART },
      }
      yield this.end('tool_calls')
      return
    }
    const accepted = previous.some((r) => r.name === 'render_chart' && r.result.ok === true)
    yield {
      type: 'text.delta',
      text: accepted
        ? 'Tokyo rose fastest.'
        : 'I can only chart numbers from a search, a tool or your message.',
    }
    yield this.end()
  }

  private async *groundedAnswer(): AsyncIterable<StepEvent> {
    yield { type: 'builtin_tool', tool: 'web_search', phase: 'start', callId: 'stub-grounded' }
    yield { type: 'builtin_tool', tool: 'web_search', phase: 'end', callId: 'stub-grounded' }
    yield { type: 'text.delta', text: 'Rents rose in both cities, faster in Tokyo.' }
    yield {
      type: 'citations',
      queries: ['tokyo rent 2026', 'osaka rent 2026'],
      sources: [
        { title: 'Rent report 2026', url: 'https://example.com/rent', domain: 'example.com' },
        { title: 'news.example', url: 'https://news.example/osaka' },
      ],
      attribution: { provider: 'google', html: STUB_SEARCH_SUGGESTIONS },
    }
  }

  private async *groundedChartReply(req: StepRequest): AsyncIterable<StepEvent> {
    yield* this.stepThought(req)
    if (req.previousSteps.length > 0) {
      yield { type: 'text.delta', text: 'Tokyo rose fastest.' }
      yield this.end()
      return
    }
    yield* this.groundedAnswer()
    if (!req.tools.some((tool) => tool.name === 'render_chart')) {
      yield this.end()
      return
    }
    yield {
      type: 'tool_call',
      call: {
        callId: 'stub-chart',
        name: 'render_chart',
        args: { ...STUB_CHART, yLabel: 'Monthly rent (JPY)' },
      },
    }
    yield this.end('tool_calls')
  }

  private async *stepThought(req: StepRequest): AsyncIterable<StepEvent> {
    if (!req.reasoning?.summaries) return
    const heading = req.previousSteps.length === 0 ? 'Planning the answer' : 'Wrapping up'
    yield { type: 'reasoning.delta', text: `**${heading}** step ${req.previousSteps.length + 1}.` }
  }

  private async *diagramReply(
    req: StepRequest,
    diagram: DiagramProps,
    intro: string,
    closing: string
  ): AsyncIterable<StepEvent> {
    if (!req.tools.some((tool) => tool.name === 'render_diagram')) {
      yield { type: 'text.delta', text: `${intro}\n\n${diagramFallbackText(diagram)}` }
      yield this.end()
      return
    }
    if (req.previousSteps.length === 0) {
      yield { type: 'text.delta', text: intro }
      yield {
        type: 'tool_call',
        call: { callId: 'stub-diagram', name: 'render_diagram', args: diagram },
      }
      yield this.end('tool_calls')
      return
    }
    yield { type: 'text.delta', text: closing }
    yield this.end()
  }

  private async *quizReply(req: StepRequest): AsyncIterable<StepEvent> {
    const step = req.previousSteps.length
    if (step === 0) {
      yield {
        type: 'tool_call',
        call: { callId: 'stub-quiz-mistakes', name: 'get_english_mistakes', args: {} },
      }
      yield this.end('tool_calls')
      return
    }
    if (step === 1) {
      if (!req.tools.some((tool) => tool.name === 'render_flashcards')) {
        yield { type: 'text.delta', text: flashcardsFallbackText(STUB_DECK) }
        yield this.end()
        return
      }
      yield {
        type: 'tool_call',
        call: { callId: 'stub-quiz-cards', name: 'render_flashcards', args: STUB_DECK },
      }
      yield this.end('tool_calls')
      return
    }
    yield { type: 'text.delta', text: '3 cards from your saved mistakes.' }
    yield this.end()
  }

  private async *sequenceReply(req: StepRequest): AsyncIterable<StepEvent> {
    const intro = 'Here is the request flow.'
    if (!req.tools.some((tool) => tool.name === 'render_sequence')) {
      yield { type: 'text.delta', text: `${intro}\n\n${sequenceFallbackText(STUB_SEQUENCE)}` }
      yield this.end()
      return
    }
    if (req.previousSteps.length === 0) {
      yield { type: 'text.delta', text: intro }
      yield {
        type: 'tool_call',
        call: { callId: 'stub-sequence', name: 'render_sequence', args: STUB_SEQUENCE },
      }
      yield this.end('tool_calls')
      return
    }
    yield { type: 'text.delta', text: 'The backend saves the message once, at the end.' }
    yield this.end()
  }

  private async *tableReply(req: StepRequest): AsyncIterable<StepEvent> {
    yield* this.stepThought(req)
    if (req.system.includes(OPENUI_FENCE)) {
      yield* this.textModeTableReply(req.userMessage, OPENUI_TABLES)
      return
    }
    if (req.system.includes(A2UI_FENCE)) {
      yield* this.textModeTableReply(req.userMessage, A2UI_TABLES)
      return
    }
    if (!req.tools.some((tool) => tool.name === 'render_table')) {
      yield { type: 'text.delta', text: `Here are the rents.\n\n${tableFallbackText(STUB_TABLE)}` }
      yield this.end()
      return
    }
    if (req.previousSteps.length === 0) {
      yield { type: 'text.delta', text: 'Here are the rents.' }
      yield {
        type: 'tool_call',
        call: { callId: 'stub-table', name: 'render_table', args: STUB_TABLE },
      }
      yield this.end('tool_calls')
      return
    }
    yield { type: 'text.delta', text: 'Tokyo is the most expensive.' }
    yield this.end()
  }

  private async *wideTableReply(req: StepRequest): AsyncIterable<StepEvent> {
    if (req.previousSteps.length === 0) {
      yield { type: 'text.delta', text: 'Here are the rents by year.' }
      yield {
        type: 'tool_call',
        call: { callId: 'stub-wide-table', name: 'render_table', args: STUB_WIDE_TABLE },
      }
      yield this.end('tool_calls')
      return
    }
    yield { type: 'text.delta', text: 'Tokyo rose the most.' }
    yield this.end()
  }

  private async *a2uiAgentReply(req: StepRequest): AsyncIterable<StepEvent> {
    const source = A2UI_AGENT_BLOCKS[req.userMessage.split(/\s/)[0]]
    if (!source || !req.system.includes(A2UI_AGENT_MARK)) {
      yield { type: 'text.delta', text: 'The A2UI agent SDK is not enabled for this reply.' }
      yield this.end()
      return
    }
    const block = `Here you go.\n<a2ui>\n${source}\n</a2ui>\nAsk if you need more.`
    const half = Math.floor(block.length / 2)
    yield { type: 'text.delta', text: block.slice(0, 18) }
    yield { type: 'text.delta', text: block.slice(18, half) }
    yield { type: 'text.delta', text: block.slice(half) }
    yield this.end()
  }

  private async *openUILibraryReply(req: StepRequest): AsyncIterable<StepEvent> {
    const source = OPENUI_LIBRARY_BLOCKS[req.userMessage.split(/\s/)[0]]
    if (!source || !req.system.includes(OPENUI_LIBRARY_MARK)) {
      yield { type: 'text.delta', text: 'The OpenUI library is not enabled for this reply.' }
      yield this.end()
      return
    }
    const half = Math.floor(source.length / 2)
    yield { type: 'text.delta', text: `Here you go.\n\`\`\`openui-lang\n${source.slice(0, half)}` }
    yield { type: 'text.delta', text: `${source.slice(half)}\n\`\`\`\nAsk if you need more.` }
    yield this.end()
  }

  private async *textModeTableReply(
    userMessage: string,
    tables: TextModeTables
  ): AsyncIterable<StepEvent> {
    const variant = userMessage.split(/\s/)[0]
    const source =
      variant === '/table-broken'
        ? tables.broken
        : variant === '/table-html'
          ? tables.html
          : tables.table
    const half = Math.floor(source.length / 2)
    yield { type: 'text.delta', text: 'Here are the rents.\n```' + tables.tag.slice(0, 2) }
    yield { type: 'text.delta', text: `${tables.tag.slice(2)}\n${source.slice(0, half)}` }
    if (variant === '/table-unclosed') {
      yield { type: 'text.delta', text: source.slice(half, half + 20) }
      yield this.end()
      return
    }
    yield { type: 'text.delta', text: `${source.slice(half)}\n\`\`` }
    yield { type: 'text.delta', text: '`\nTokyo is the most expensive.' }
    yield this.end()
  }

  private async *ponderReply(step: number): AsyncIterable<StepEvent> {
    await delay(PONDER_DELAY_MS)
    if (step === 0) {
      yield {
        type: 'tool_call',
        call: {
          callId: 'stub-ponder',
          name: 'save_english_mistake',
          args: {
            originalText: 'Explain what cpu is',
            correctedText: 'Explain what a CPU is',
            category: 'article',
            severity: 'low',
            patternKey: 'article_before_countable_noun',
            type: 'mistake',
          },
        },
      }
      yield this.end('tool_calls')
      return
    }
    yield { type: 'text.delta', text: 'Here is my answer after pondering.' }
    yield this.end()
  }

  private async *museReply(step: number): AsyncIterable<StepEvent> {
    if (step > 0) {
      yield {
        type: 'reasoning.delta',
        text: '**Wrapping up** I combine the facts into one answer.',
      }
      await delay(MUSE_DELAY_MS)
      yield { type: 'text.delta', text: 'Here is my answer after musing.' }
      yield this.end()
      return
    }
    yield { type: 'reasoning.delta', text: '**Reading the question** I check what is being asked' }
    await delay(MUSE_DELAY_MS)
    yield { type: 'reasoning.delta', text: ' and which sources would help.' }
    await delay(MUSE_DELAY_MS)
    yield { type: 'builtin_tool', tool: 'web_search', phase: 'start', callId: 'stub-muse-search' }
    yield { type: 'builtin_tool', tool: 'web_search', phase: 'end', callId: 'stub-muse-search' }
    yield { type: 'text.delta', text: 'First, the facts.' }
    yield {
      type: 'tool_call',
      call: {
        callId: 'stub-muse',
        name: 'save_english_mistake',
        args: {
          originalText: 'Explain what cpu is',
          correctedText: 'Explain what a CPU is',
          category: 'article',
          severity: 'low',
          patternKey: 'article_before_countable_noun',
          type: 'mistake',
        },
      },
    }
    yield this.end('tool_calls')
  }

  private mistakesCall(step: number): StepEvent {
    return {
      type: 'tool_call',
      call: { callId: `stub-c${step}`, name: 'get_english_mistakes', args: {} },
    }
  }

  private async *slowReply(signal: AbortSignal): AsyncIterable<StepEvent> {
    yield { type: 'text.delta', text: 'Slow reply started.' }
    for (let i = 0; i < SLOW_CHUNKS; i++) {
      await delay(SLOW_CHUNK_DELAY_MS)
      if (signal.aborted) return
      yield { type: 'text.delta', text: ' More.' }
    }
    yield this.end()
  }

  private end(reason: 'complete' | 'max_tokens' | 'tool_calls' = 'complete'): StepEvent {
    return {
      type: 'step.end',
      reason,
      providerState: { adapter: this.name, data: null },
    }
  }
}
