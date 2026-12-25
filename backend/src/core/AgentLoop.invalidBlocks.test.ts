import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StreamItem, TurnOptions } from '../providers/AIProvider'
import { AgentLoop } from './AgentLoop'
import type { AgentLoopOptions } from './AgentLoop'
import { ScriptedAdapter, stepEnd, text, toolCall } from './testing/ScriptedAdapter'
import type { StepEvent } from './model'
import { openUILibraryFormat } from '../ui/formats/openuiLibrary'
import { a2uiAgentFormat } from '../ui/formats/a2uiAgent'

const SECRET = 'zqxprivatezqx'

const options: AgentLoopOptions = {
  webSearch: false,
  maxSteps: 5,
  uiComponents: ['table', 'chart', 'diagram', 'sequence', 'flashcards'],
  formats: { openui: openUILibraryFormat, a2ui: a2uiAgentFormat },
}

const OPENUI_DIAGRAM = [
  'root = Card([header, note, door])',
  `header = CardHeader("Door ${SECRET}")`,
  `note = TextContent("A door ${SECRET} opens and shuts.")`,
  `door = Diagram("state", "Door ${SECRET}", null, [{id: "start", label: "Start ${SECRET}", shape: "start"}, {id: "shut", label: "Shut ${SECRET}", shape: "start"}], [{from: "start", to: "shut", label: "${SECRET}"}])`,
].join('\n')

const A2UI_DIAGRAM = [
  'surface("answer")',
  'root = Column([intro, door])',
  `intro = Text("A door ${SECRET} opens and shuts.")`,
  `door = Diagram("state", "Door ${SECRET}", "down", [{id: "start", label: "Start ${SECRET}", shape: "start"}, {id: "shut", label: "Shut ${SECRET}", shape: "start"}], [{from: "start", to: "shut", label: "${SECRET}"}])`,
].join('\n')

interface Fixture {
  name: string
  mode: 'openui' | 'a2ui'
  reply: string
  code: string
  notice: string
  failure: Record<string, unknown>
}

const OPENUI_NOTICE = 'the OpenUI Lang block was'
const A2UI_NOTICE = 'the A2UI block was'

const FIXTURES: Fixture[] = [
  {
    name: 'OpenUI library: one Diagram breaks a rule',
    mode: 'openui',
    reply: `Here it is.\n\`\`\`openui-lang\n${OPENUI_DIAGRAM}\n\`\`\`\n`,
    code: 'invalid',
    notice: `${OPENUI_NOTICE} invalid`,
    failure: {
      code: 'invalid',
      component: 'Diagram',
      rule: 'diagram.state_one_start',
      path: 'nodes.1.shape',
    },
  },
  {
    name: 'OpenUI library: a block that does not parse',
    mode: 'openui',
    reply: `Here it is.\n\`\`\`openui-lang\nroot = Card([[[ "${SECRET}" ))) = =\n\`\`\`\n`,
    code: 'syntax',
    notice: `${OPENUI_NOTICE} invalid`,
    failure: { code: 'syntax' },
  },
  {
    name: 'OpenUI library: a block cut off before its fence closes',
    mode: 'openui',
    reply: `Here it is.\n\`\`\`openui-lang\nroot = Card([header])\nheader = CardHeader("${SECRET}`,
    code: 'unclosed',
    notice: `${OPENUI_NOTICE} cut off`,
    failure: { code: 'unclosed' },
  },
  {
    name: 'A2UI: one Diagram breaks a rule',
    mode: 'a2ui',
    reply: `Here it is.\n<a2ui>\n${A2UI_DIAGRAM}\n</a2ui>\n`,
    code: 'invalid',
    notice: `${A2UI_NOTICE} invalid`,
    failure: {
      code: 'invalid',
      component: 'Diagram',
      rule: 'diagram.state_one_start',
      path: 'nodes.1.shape',
    },
  },
  {
    name: 'A2UI: a block that does not parse',
    mode: 'a2ui',
    reply: `Here it is.\n<a2ui>\nsurface("answer")\nroot = Column([[[ "${SECRET}" ))) = =\n</a2ui>\n`,
    code: 'syntax',
    notice: `${A2UI_NOTICE} invalid`,
    failure: { code: 'syntax' },
  },
  {
    name: 'A2UI: a block cut off before it closes',
    mode: 'a2ui',
    reply: `Here it is.\n<a2ui>\nsurface("answer")\nroot = Column([intro])\nintro = Text("${SECRET}`,
    code: 'unclosed',
    notice: `${A2UI_NOTICE} cut off`,
    failure: { code: 'unclosed' },
  },
]

function consoleLines(): string[] {
  return (['info', 'warn', 'log', 'error'] as const).flatMap((method) =>
    vi.mocked(console[method]).mock.calls.map((args) => args.map(String).join(' '))
  )
}

function logged(event: string): Record<string, unknown>[] {
  return consoleLines()
    .filter((line) => line.includes(`"${event}"`))
    .map((line) => JSON.parse(line))
}

async function run(steps: StepEvent[][], turn: TurnOptions, opts = options) {
  const items: StreamItem[] = []
  const loop = new AgentLoop(new ScriptedAdapter(steps), opts)
  for await (const item of loop.chatStream([], `explain ${SECRET}`, vi.fn(), undefined, turn)) {
    items.push(item)
  }
  return items
}

function shown(items: StreamItem[]) {
  return {
    ui: items.filter((i) => typeof i !== 'string' && i.type === 'ui').length,
    notices: items.flatMap((i) =>
      typeof i !== 'string' && i.type === 'notice' && i.kind === 'ui_fallback' ? [i.text] : []
    ),
    text: items.filter((i): i is string => typeof i === 'string').join(''),
  }
}

beforeEach(() => {
  for (const method of ['info', 'warn', 'log', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation(() => {})
  }
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('invalid blocks today, per mode', () => {
  it.each(FIXTURES)('$name: notice plus the source as code, no UI', async (fixture) => {
    const items = await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
    const display = shown(items)
    expect(display.ui).toBe(0)
    expect(display.notices).toHaveLength(1)
    expect(display.notices[0]).toContain(fixture.notice)
    expect(display.notices[0]).toContain('so here it is as text')
    expect(display.text).toContain('```')
    expect(display.text).toContain(SECRET)
  })

  it.each(FIXTURES)('$name: logged as one fallback with its code', async (fixture) => {
    await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
    expect(logged('genui.turn')[0]).toMatchObject({
      mode: fixture.mode,
      blocks: 1,
      rendered: 0,
      fallbacks: 1,
      failureCodes: [fixture.code],
    })
  })

  it.each(FIXTURES)(
    '$name: genui.block_failure names the component and rule, if any',
    async (fixture) => {
      await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
      const [failure] = logged('genui.block_failure')
      expect(failure).toMatchObject({
        event: 'genui.block_failure',
        mode: fixture.mode,
        ...fixture.failure,
      })
      if (!('rule' in fixture.failure)) expect(failure.path).toBeUndefined()
    }
  )

  it.each(FIXTURES)('$name: no user or model text reaches the logs', async (fixture) => {
    await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
    const lines = consoleLines()
    expect(lines.some((line) => line.includes('genui.block_failure'))).toBe(true)
    for (const line of lines) expect(line).not.toContain(SECRET)
  })

  it.each(FIXTURES)('$name: hands the decode errors to onDecodeErrors', async (fixture) => {
    const onDecodeErrors = vi.fn()
    await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode, onDecodeErrors })
    expect(onDecodeErrors).toHaveBeenCalledTimes(1)
    const [errors] = onDecodeErrors.mock.calls[0] as [string[]]
    expect(errors.length).toBeGreaterThan(0)
  })

  it('Tools: an invalid render_diagram call goes back to the model as an error, counted, never logged as a block', async () => {
    const bad = {
      kind: 'state',
      title: `Door ${SECRET}`,
      direction: null,
      nodes: [
        { id: 'start', label: `Start ${SECRET}`, shape: 'start', tone: null },
        { id: 'shut', label: `Shut ${SECRET}`, shape: 'start', tone: null },
      ],
      edges: [{ from: 'start', to: 'shut', label: null }],
      caption: null,
    }
    const items = await run(
      [
        [toolCall('render_diagram', bad, 'd1'), stepEnd('tool_calls')],
        [text('As text.'), stepEnd()],
      ],
      { outputMode: 'tools' }
    )
    expect(shown(items).ui).toBe(0)
    expect(logged('genui.turn')[0]).toMatchObject({
      toolRenderCalls: 1,
      toolInvalidCalls: 1,
      fallbacks: 0,
    })
    expect(logged('genui.block_failure')).toEqual([])
    for (const line of consoleLines()) expect(line).not.toContain(SECRET)
  })
})
