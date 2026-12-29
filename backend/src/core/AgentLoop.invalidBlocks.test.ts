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

interface PartialFixture {
  name: string
  mode: 'openui' | 'a2ui'
  reply: string
}

const PARTIAL: PartialFixture[] = [
  {
    name: 'OpenUI library: one Diagram breaks a rule',
    mode: 'openui',
    reply: `Here it is.\n\`\`\`openui-lang\n${OPENUI_DIAGRAM}\n\`\`\`\n`,
  },
  {
    name: 'A2UI: one Diagram breaks a rule',
    mode: 'a2ui',
    reply: `Here it is.\n<a2ui>\n${A2UI_DIAGRAM}\n</a2ui>\n`,
  },
]

interface WholeFixture {
  name: string
  mode: 'openui' | 'a2ui'
  reply: string
  code: string
  summary: string | null
}

const TEXT_VERSION = "Couldn't show this as UI, so here is a text version."
const NO_TEXT_VERSION = "Couldn't show this as UI."

const WHOLE: WholeFixture[] = [
  {
    name: 'OpenUI library: a block that does not parse',
    mode: 'openui',
    reply: `Here it is.\n\`\`\`openui-lang\nroot = Card([[[ "${SECRET}" ))) = =\n\`\`\`\n`,
    code: 'syntax',
    summary: null,
  },
  {
    name: 'OpenUI library: a block cut off before its fence closes',
    mode: 'openui',
    reply: `Here it is.\n\`\`\`openui-lang\nroot = Card([header])\nheader = CardHeader("${SECRET}`,
    code: 'unclosed',
    summary: SECRET,
  },
  {
    name: 'OpenUI library: a component the library does not have',
    mode: 'openui',
    reply: `Here it is.\n\`\`\`openui-lang\nroot = Card([note, clip])\nnote = TextContent("Readable ${SECRET}")\nclip = Video("https://v.example/a")\n\`\`\`\n`,
    code: 'unknown_component',
    summary: `Readable ${SECRET}`,
  },
  {
    name: 'OpenUI library: an http link next to a component the library does not have',
    mode: 'openui',
    reply: `Here it is.\n\`\`\`openui-lang\nroot = Card([note, clip])\nnote = TextContent("Readable ${SECRET}, see [the guide](http://old.example/a).")\nclip = Video("https://v.example/a")\n\`\`\`\n`,
    code: 'unknown_component',
    summary: `Readable ${SECRET}, see the guide.`,
  },
  {
    name: 'A2UI: a block that does not parse',
    mode: 'a2ui',
    reply: `Here it is.\n<a2ui>\nsurface("answer")\nroot = Column([[[ "${SECRET}" ))) = =\n</a2ui>\n`,
    code: 'syntax',
    summary: null,
  },
  {
    name: 'A2UI: a block cut off before it closes',
    mode: 'a2ui',
    reply: `Here it is.\n<a2ui>\nsurface("answer")\nroot = Column([intro])\nintro = Text("${SECRET}`,
    code: 'unclosed',
    summary: null,
  },
  {
    name: 'A2UI: a link that is not https',
    mode: 'a2ui',
    reply: `Here it is.\n<a2ui>\nsurface("answer")\nroot = Column([note])\nnote = Text("Readable ${SECRET}, see [the guide](http://old.example/a).")\n</a2ui>\n`,
    code: 'invalid',
    summary: `Readable ${SECRET}, see the guide.`,
  },
  {
    name: 'A2UI: a markdown link to http (Codex 5055777992)',
    mode: 'a2ui',
    reply: `Here it is.\n<a2ui>\nsurface("answer")\nroot = Column([note, go])\nnote = Text("Readable ${SECRET}")\ngo = Text("[Go](http://example.com)")\n</a2ui>\n`,
    code: 'invalid',
    summary: 'Go',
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

function notices(items: StreamItem[]) {
  return items.flatMap((i) =>
    typeof i !== 'string' && i.type === 'notice' && i.kind === 'ui_fallback' ? [i] : []
  )
}

describe('one corgi component breaks a rule: the rest of the block still shows (A)', () => {
  it.each(PARTIAL)('$name: the card renders, with no notice and no code', async (fixture) => {
    const items = await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
    const display = shown(items)
    expect(display.ui).toBe(1)
    expect(display.notices).toEqual([])
    expect(display.text).not.toContain('```')
  })

  it.each(PARTIAL)(
    "$name: the card's text version says the diagram couldn't be shown and outlines it",
    async (fixture) => {
      const items = await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
      const ui = items.find((i) => typeof i !== 'string' && i.type === 'ui')
      if (!ui || typeof ui === 'string' || ui.type !== 'ui') throw new Error('no ui item')
      expect(ui.fallbackText).toContain("This diagram couldn't be shown.")
      expect(ui.fallbackText).toContain(`1. Start ${SECRET}`)
    }
  )

  it.each(PARTIAL)('$name: counted as rendered, with one partial failure', async (fixture) => {
    await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
    expect(logged('genui.turn')[0]).toMatchObject({
      mode: fixture.mode,
      blocks: 1,
      rendered: 1,
      fallbacks: 0,
      failureCodes: [],
      partialFailures: 1,
    })
  })

  it.each(PARTIAL)(
    '$name: genui.block_failure says component_invalid, with the component and rule',
    async (fixture) => {
      await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
      expect(logged('genui.block_failure')).toEqual([
        {
          severity: 'INFO',
          event: 'genui.block_failure',
          mode: fixture.mode,
          code: 'component_invalid',
          component: 'Diagram',
          rule: 'diagram.state_one_start',
          path: 'nodes.1.shape',
        },
      ])
    }
  )

  it.each(PARTIAL)('$name: no user or model text reaches the logs', async (fixture) => {
    await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
    const lines = consoleLines()
    expect(lines.some((line) => line.includes('genui.block_failure'))).toBe(true)
    for (const line of lines) expect(line).not.toContain(SECRET)
  })
})

describe('the whole block is unusable: a notice and a text version, never the raw code (B)', () => {
  it.each(WHOLE)(
    '$name: the notice promises a text version only when it carries one, never the code',
    async (fixture) => {
      const items = await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
      const display = shown(items)
      expect(display.ui).toBe(0)
      expect(display.notices).toEqual([fixture.summary ? TEXT_VERSION : NO_TEXT_VERSION])
      expect(display.text).toBe('Here it is.\n')
      const [notice] = notices(items)
      expect(notice.fallbackText ?? '').not.toContain('```')
      expect(notice.fallbackText ?? '').not.toContain('root =')
      if (fixture.summary) expect(notice.fallbackText).toContain(fixture.summary)
      else expect(notice).not.toHaveProperty('fallbackText')
    }
  )

  it.each(WHOLE)(
    '$name: the text summary holds no link the link policy rejects',
    async (fixture) => {
      const items = await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
      const [notice] = notices(items)
      expect(notice.fallbackText ?? '').not.toContain('http://')
    }
  )

  it.each(WHOLE.filter((f) => f.summary))(
    '$name: the suggestion prompt sees the text version the user saw, never the source',
    async (fixture) => {
      const adapter = new ScriptedAdapter([[text(fixture.reply), stepEnd()]])
      const loop = new AgentLoop(adapter, options)
      for await (const item of loop.chatStream([], 'explain', vi.fn(), undefined, {
        outputMode: fixture.mode,
      })) {
        expect(item).toBeDefined()
      }
      const [request] = adapter.structuredRequests
      expect(request.prompt).toContain(fixture.summary)
      expect(request.prompt).not.toContain('root =')
    }
  )

  it.each(WHOLE)('$name: keeps the raw source on the notice, out of sight', async (fixture) => {
    const items = await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
    const [notice] = notices(items)
    expect(notice.source).toContain('root =')
    expect(notice.source).toContain(SECRET)
  })

  it.each(WHOLE)('$name: logged as one fallback with its code', async (fixture) => {
    await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
    expect(logged('genui.turn')[0]).toMatchObject({
      mode: fixture.mode,
      blocks: 1,
      rendered: 0,
      fallbacks: 1,
      failureCodes: [fixture.code],
      partialFailures: 0,
    })
  })

  it.each(WHOLE)('$name: genui.block_failure carries its code', async (fixture) => {
    await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
    expect(logged('genui.block_failure')[0]).toMatchObject({
      event: 'genui.block_failure',
      mode: fixture.mode,
      code: fixture.code,
    })
  })

  it.each(WHOLE)('$name: no user or model text reaches the logs', async (fixture) => {
    await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode })
    const lines = consoleLines()
    expect(lines.some((line) => line.includes('genui.block_failure'))).toBe(true)
    for (const line of lines) expect(line).not.toContain(SECRET)
  })

  it.each(WHOLE)('$name: hands the decode errors to onDecodeErrors', async (fixture) => {
    const onDecodeErrors = vi.fn()
    await run([[text(fixture.reply), stepEnd()]], { outputMode: fixture.mode, onDecodeErrors })
    expect(onDecodeErrors).toHaveBeenCalledTimes(1)
    const [errors] = onDecodeErrors.mock.calls[0] as [string[]]
    expect(errors.length).toBeGreaterThan(0)
  })
})

describe('Tools stays as it was', () => {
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
