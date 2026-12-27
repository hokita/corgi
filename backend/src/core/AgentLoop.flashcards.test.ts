import { describe, it, expect, vi } from 'vitest'
import type { FunctionExecutor, StreamItem } from '../providers/AIProvider'
import { AgentLoop } from './AgentLoop'
import type { AgentLoopOptions } from './AgentLoop'
import { ScriptedAdapter, stepEnd, text, toolCall } from './testing/ScriptedAdapter'
import type { StepEvent } from './model'
import type { ChartProps, FlashcardsProps } from '../ui/shared/catalog'

const deck: FlashcardsProps = {
  title: 'Mistakes',
  cards: [{ front: 'She is ___ honest person.', back: 'an', note: null, tag: 'article' }],
}
const chart: ChartProps = {
  kind: 'bar',
  title: 'Count',
  x: { label: 'Day', type: 'category', values: ['Mon', 'Tue'] },
  series: [{ label: 'Mistakes', values: [1, 2] }],
  yLabel: null,
  unit: null,
  stacked: null,
}
const options: AgentLoopOptions = {
  webSearch: true,
  maxSteps: 5,
  uiComponents: ['chart', 'flashcards'],
}

async function run(
  steps: StepEvent[][],
  message: string,
  executor: FunctionExecutor = vi.fn<FunctionExecutor>().mockResolvedValue({ mistakes: [] })
) {
  const adapter = new ScriptedAdapter(steps)
  const items: StreamItem[] = []
  for await (const item of new AgentLoop(adapter, options).chatStream([], message, executor)) {
    items.push(item)
  }
  return { adapter, items }
}

const shown = (items: StreamItem[], component: string) =>
  items.some((i) => typeof i !== 'string' && i.type === 'ui' && i.component === component)

function resultOf(adapter: ScriptedAdapter, step: number, name: string) {
  return adapter.requests[step].previousSteps.flatMap((s) => s.results).find((r) => r.name === name)
    ?.result
}

const cardsAfterMistakes = (name = 'get_english_mistakes') => [
  [toolCall(name, {}), stepEnd('tool_calls')],
  [toolCall('render_flashcards', deck), stepEnd('tool_calls')],
  [text('Here you go.'), stepEnd()],
]

describe('AgentLoop render_flashcards study material', () => {
  it('rejects flashcards made from memory, even when the user wrote a number', async () => {
    const { adapter, items } = await run(
      [
        [toolCall('render_flashcards', deck), stepEnd('tool_calls')],
        [text('Let me fetch your mistakes first.'), stepEnd()],
      ],
      'quiz me on 5 phrasal verbs'
    )
    expect(shown(items, 'flashcards')).toBe(false)
    expect(resultOf(adapter, 1, 'render_flashcards')).toMatchObject({
      ok: false,
      errors: [
        'No material for flashcards: call get_english_mistakes first, or ask the user to paste what to study.',
      ],
    })
  })

  it('accepts flashcards after get_english_mistakes returned in an earlier step', async () => {
    const { items } = await run(cardsAfterMistakes(), 'quiz me on my mistakes')
    expect(shown(items, 'flashcards')).toBe(true)
  })

  it('does not count other data tools or a failed get_english_mistakes', async () => {
    const other = await run(cardsAfterMistakes('get_hacker_news_briefing'), 'quiz me')
    expect(shown(other.items, 'flashcards')).toBe(false)
    const failed = await run(
      cardsAfterMistakes(),
      'quiz me',
      vi.fn<FunctionExecutor>().mockResolvedValue({ error: 'firestore down' })
    )
    expect(shown(failed.items, 'flashcards')).toBe(false)
  })

  it('accepts flashcards from material the user pasted (200 characters or more)', async () => {
    const notes = 'Make flashcards from my notes: ' + 'present perfect vs past simple. '.repeat(6)
    expect(notes.length).toBeGreaterThanOrEqual(200)
    const { items } = await run(
      [
        [toolCall('render_flashcards', deck), stepEnd('tool_calls')],
        [text('Done.'), stepEnd()],
      ],
      notes
    )
    expect(shown(items, 'flashcards')).toBe(true)
  })

  it('leaves the chart rule as it was', async () => {
    const { items } = await run(
      [
        [toolCall('render_chart', chart), stepEnd('tool_calls')],
        [text('Done.'), stepEnd()],
      ],
      'chart 1 on Mon and 2 on Tue'
    )
    expect(shown(items, 'bar_chart')).toBe(true)
  })
})
