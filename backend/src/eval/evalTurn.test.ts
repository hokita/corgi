import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { AgentLoop } from '../core/AgentLoop'
import type { AgentLoopOptions } from '../core/AgentLoop'
import { ScriptedAdapter, stepEnd, text, toolCall } from '../core/testing/ScriptedAdapter'
import { TurnLineCapture, evalExecutor, evalTurn, quotaStop, storedMessage } from './evalTurn'
import type { ModePrompt } from './evalTurn'
import type { AIProvider, StreamItem, UiItem } from '../providers/AIProvider'
import { openUILibraryFormat } from '../ui/formats/openuiLibrary'

const prompt: ModePrompt = { id: 'P01', category: 'table', text: 'show rents', uiSuited: true }

const table = {
  title: 'Rent',
  columns: [
    { label: 'City', align: null, format: null },
    { label: 'Yen', align: null, format: 'currency' },
  ],
  rows: [{ cells: ['Tokyo', 152000] }],
  caption: null,
}

function loopFor(
  script: ConstructorParameters<typeof ScriptedAdapter>[0],
  formats?: AgentLoopOptions['formats']
): AgentLoop {
  return new AgentLoop(new ScriptedAdapter(script), {
    webSearch: false,
    maxSteps: 3,
    uiComponents: ['table'],
    ...(formats && { formats }),
  })
}

function withCapture<T>(capture: TurnLineCapture, work: () => Promise<T>): Promise<T> {
  const original = console.info
  console.info = (...args: unknown[]) => capture.hook(String(args[0]))
  return work().finally(() => {
    console.info = original
  })
}

describe('evalTurn', () => {
  it('records the items, the genui.turn line and the stored message of one turn', async () => {
    const capture = new TurnLineCapture()
    const loop = loopFor([[{ type: 'reasoning.delta', text: 'thinking' }, text('Hi'), stepEnd()]])
    const record = await withCapture(capture, () => evalTurn(loop, prompt, 'tools', 'r1', capture))
    expect(record).toMatchObject({
      id: 'P01',
      mode: 'tools',
      run: 'r1',
      items: [{ type: 'reasoning', text: 'thinking' }, 'Hi'],
    })
    expect(record.metrics).toMatchObject({ event: 'genui.turn', steps: 1, requestedMode: 'tools' })
    expect(record.message.content).toBe('Hi')
    expect(record.message.parts).toMatchObject([
      { type: 'reasoning', summary: 'thinking' },
      { type: 'text', text: 'Hi' },
    ])
    expect(record.error).toBeUndefined()
  })

  it('stamps the models the turn ran on, so --summarize can report them later', async () => {
    const capture = new TurnLineCapture()
    const models = { chat: 'gemini-helium', suggestions: 'gemini-3.5-flash-lite' }
    const loop = loopFor([[text('Hi'), stepEnd()]])
    const record = await withCapture(capture, () =>
      evalTurn(loop, prompt, 'tools', 'r1', capture, models)
    )
    expect(record.models).toEqual(models)
  })

  it('keeps the decode errors of a fallback, counts a failed component as partial, and none for a clean turn', async () => {
    const capture = new TurnLineCapture()
    const block = [
      'Here.',
      '```openui-lang',
      'root = Card([d])',
      'd = Diagram("state", "Door", null, [{id: "a", label: "A", shape: "start"}, {id: "b", label: "B", shape: "start"}], [{from: "a", to: "b"}])',
      '```',
      '',
    ].join('\n')
    const loop = new AgentLoop(new ScriptedAdapter([[text(block), stepEnd()]]), {
      webSearch: false,
      maxSteps: 3,
      uiComponents: ['diagram'],
      formats: { openui: openUILibraryFormat },
    })
    const record = await withCapture(capture, () => evalTurn(loop, prompt, 'openui', 'r1', capture))
    expect(record.decodeErrors).toBeUndefined()
    expect(record.metrics).toMatchObject({ rendered: 1, fallbacks: 0, partialFailures: 1 })
    const broken = await withCapture(capture, () =>
      evalTurn(
        loopFor([[text('Here.\n```openui-lang\nroot = Card([[[ ))) = =\n```\n'), stepEnd()]], {
          openui: openUILibraryFormat,
        }),
        prompt,
        'openui',
        'r1',
        capture
      )
    )
    expect(broken.decodeErrors?.length).toBeGreaterThan(0)
    const clean = await withCapture(capture, () =>
      evalTurn(loopFor([[text('Hi'), stepEnd()]]), prompt, 'tools', 'r1', capture)
    )
    expect(clean.decodeErrors).toBeUndefined()
  })

  it('stores a rendered table as a ui part', async () => {
    const capture = new TurnLineCapture()
    const loop = loopFor([
      [text('Rents 2026:'), toolCall('render_table', table, 't1'), stepEnd('tool_calls')],
      [text('Done.'), stepEnd()],
    ])
    const record = await withCapture(capture, () => evalTurn(loop, prompt, 'tools', 'r1', capture))
    expect(record.message.parts.map((p) => p.type)).toContain('ui')
  })

  it('stores openui and a2ui parts as ui parts, as the client does with the library flags on', () => {
    const openui = {
      type: 'ui',
      component: 'openui',
      version: 1,
      props: { source: 'root = Card([TextContent("Hi")])' },
      fallbackText: 'Hi as text',
    } as UiItem
    const a2ui: UiItem = {
      type: 'ui',
      component: 'a2ui',
      version: 1,
      props: { messages: [] },
      fallbackText: 'Surface as text',
    }
    const message = storedMessage(['Here:', openui, a2ui])
    expect(message.parts.map((p) => p.type)).toEqual(['text', 'ui', 'ui'])
  })

  it('rebuilds the same stored message from the recorded items', async () => {
    const capture = new TurnLineCapture()
    const loop = loopFor([
      [text('Rents 2026:'), toolCall('render_table', table, 't1'), stepEnd('tool_calls')],
      [text('Done.'), stepEnd()],
    ])
    const record = await withCapture(capture, () => evalTurn(loop, prompt, 'tools', 'r1', capture))
    expect(storedMessage(record.items as StreamItem[], record.error, record.timing)).toEqual(
      record.message
    )
  })

  it('times reasoning by when the items arrived during the stream, also when rebuilt', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const capture = new TurnLineCapture()
    const thinking: AIProvider = {
      effectiveMode: (mode) => mode,
      async *chatStream() {
        yield { type: 'reasoning', text: 'thinking' }
        vi.advanceTimersByTime(40)
        yield 'Hi'
      },
    }
    const record = await evalTurn(thinking, prompt, 'tools', 'r1', capture)
    const reasoning = record.message.parts.find((p) => p.type === 'reasoning')
    expect(reasoning?.durationMs).toBe(40)
    expect(record.timing?.arrivedAtMs).toHaveLength(2)
    expect(storedMessage(record.items, record.error, record.timing)).toEqual(record.message)
  })

  it('keeps the metrics of concurrent turns apart by requested mode', async () => {
    const capture = new TurnLineCapture()
    let fastLogged: () => void = () => undefined
    const afterFast = new Promise<void>((resolve) => {
      fastLogged = resolve
    })
    const slow: AIProvider = {
      effectiveMode: (mode) => mode,
      async *chatStream(_h, _m, _e, _s, turn) {
        await afterFast
        console.info(
          JSON.stringify({ event: 'genui.turn', requestedMode: turn?.outputMode, steps: 7 })
        )
        yield 'slow'
      },
    }
    const fast: AIProvider = {
      effectiveMode: (mode) => mode,
      async *chatStream(_h, _m, _e, _s, turn) {
        console.info(
          JSON.stringify({ event: 'genui.turn', requestedMode: turn?.outputMode, steps: 1 })
        )
        fastLogged()
        yield 'fast'
      },
    }
    const [a, b] = await withCapture(capture, () =>
      Promise.all([
        evalTurn(slow, prompt, 'openui', 'r1', capture),
        evalTurn(fast, prompt, 'a2ui', 'r1', capture),
      ])
    )
    expect(a.metrics?.steps).toBe(7)
    expect(b.metrics?.steps).toBe(1)
  })

  it('records the error class and the items so far when the turn throws', async () => {
    const capture = new TurnLineCapture()
    const failing: AIProvider = {
      effectiveMode: (mode) => mode,
      async *chatStream() {
        yield 'partial'
        throw new TypeError('boom')
      },
    }
    const record = await withCapture(capture, () =>
      evalTurn(failing, prompt, 'tools', 'r1', capture)
    )
    expect(record).toMatchObject({ items: ['partial'], error: 'TypeError', metrics: null })
    expect(record).not.toHaveProperty('errorStatus')
  })

  it('marks a step cut off before it reported usage as unpriced', async () => {
    const capture = new TurnLineCapture()
    const cutOff = loopFor([[text('half an answer')]])
    const record = await withCapture(capture, () =>
      evalTurn(cutOff, prompt, 'tools', 'r1', capture)
    )
    expect(record.metrics).toMatchObject({ steps: 0, unpricedSteps: 1, inputTokens: 0 })
  })

  it.each([402, 429])('records HTTP %i from the provider and stops on it', async (status) => {
    const capture = new TurnLineCapture()
    const refused: AIProvider = {
      effectiveMode: (mode) => mode,
      async *chatStream() {
        yield* []
        throw Object.assign(new Error('refused'), { status })
      },
    }
    const record = await withCapture(capture, () =>
      evalTurn(refused, prompt, 'openui', 'r1', capture)
    )
    expect(record).toMatchObject({ error: 'Error', errorStatus: status })
    expect(quotaStop([{ ...record, id: 'P00', errorStatus: 500 }, record])).toBe(record)
  })

  it('stops on a 429 from the suggestion call even though the answer finished', async () => {
    const capture = new TurnLineCapture()
    const limited = Object.assign(new Error('rate limited'), { status: 429 })
    const loop = new AgentLoop(
      new ScriptedAdapter([[text('done'), stepEnd()]], async () => Promise.reject(limited)),
      { webSearch: false }
    )
    const record = await withCapture(capture, () => evalTurn(loop, prompt, 'tools', 'r1', capture))
    expect(record).toMatchObject({ suggestionErrorStatus: 429 })
    expect(record).not.toHaveProperty('error')
    expect(quotaStop([record])).toBe(record)
  })

  it.each([
    [
      { input: 300, output: 20 },
      { input: 300, output: 20 },
    ],
    [undefined, null],
  ])('records the suggestion call usage %j as %j', async (usage, recorded) => {
    const capture = new TurnLineCapture()
    const loop = new AgentLoop(
      new ScriptedAdapter([[text('done'), stepEnd()]], async (req) => {
        req.onUsage?.(usage)
        return { suggestions: [] }
      }),
      { webSearch: false }
    )
    const record = await withCapture(capture, () => evalTurn(loop, prompt, 'tools', 'r1', capture))
    expect(record.suggestionUsage).toEqual(recorded)
  })

  it('does not stop on other failures', async () => {
    const capture = new TurnLineCapture()
    const failing: AIProvider = {
      effectiveMode: (mode) => mode,
      async *chatStream() {
        yield* []
        throw Object.assign(new Error('down'), { status: 503 })
      },
    }
    const record = await withCapture(capture, () =>
      evalTurn(failing, prompt, 'tools', 'r1', capture)
    )
    expect(record.errorStatus).toBe(503)
    expect(quotaStop([record])).toBeUndefined()
  })

  it('ignores log lines that are not genui.turn', () => {
    const capture = new TurnLineCapture()
    capture.hook('plain text')
    capture.hook(JSON.stringify({ event: 'genui.block_failure', mode: 'tools', code: 'syntax' }))
    expect(capture.take('tools')).toBeNull()
  })
})

describe('evalExecutor', () => {
  it('returns no saved mistakes, refuses other data tools and accepts saves', async () => {
    expect(await evalExecutor('get_english_mistakes')).toEqual({ mistakes: [] })
    expect(await evalExecutor('get_hacker_news_briefing')).toEqual({
      error: 'Not available in the mode eval.',
    })
    expect(await evalExecutor('save_english_mistake')).toEqual({ ok: true })
  })
})
