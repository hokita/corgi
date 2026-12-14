import { beforeEach, describe, it, expect, vi } from 'vitest'
import {
  NodeTracerProvider,
  SimpleSpanProcessor,
  InMemorySpanExporter,
} from '@opentelemetry/sdk-trace-node'
import { startActiveObservation } from '@langfuse/tracing'
import type { StreamItem, FunctionExecutor } from '../providers/AIProvider'
import { AgentLoop } from './AgentLoop'
import { ScriptedAdapter, text, toolCall, stepEnd } from './testing/ScriptedAdapter'

const exporter = new InMemorySpanExporter()
const tracerProvider = new NodeTracerProvider({
  spanProcessors: [new SimpleSpanProcessor(exporter)],
})
tracerProvider.register()

async function collect(stream: AsyncIterable<StreamItem>): Promise<StreamItem[]> {
  const items: StreamItem[] = []
  for await (const item of stream) items.push(item)
  return items
}

function finishedSpan(name: string) {
  return exporter.getFinishedSpans().find((s) => s.name === name)
}

function toolTurn(): ScriptedAdapter {
  return new ScriptedAdapter([
    [toolCall('get_hacker_news_briefing'), stepEnd('tool_calls')],
    [text('Briefing text'), stepEnd()],
  ])
}

beforeEach(() => {
  vi.clearAllMocks()
  exporter.reset()
})

describe('AgentLoop tracing', () => {
  it('records a tool span with input args and output', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockResolvedValue({ stories: [] })
    await collect(
      new AgentLoop(toolTurn(), { webSearch: false }).chatStream([], 'Brief me', executeFn)
    )

    const tool = finishedSpan('tool:get_hacker_news_briefing')
    expect(tool).toBeDefined()
    expect(tool!.attributes['langfuse.observation.type']).toBe('tool')
    expect(JSON.parse(String(tool!.attributes['langfuse.observation.input']))).toEqual({})
    expect(JSON.parse(String(tool!.attributes['langfuse.observation.output']))).toEqual({
      stories: [],
    })
  })

  it('marks the tool span as ERROR when the tool throws', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockRejectedValue(new Error('boom'))
    await expect(
      collect(new AgentLoop(toolTurn(), { webSearch: false }).chatStream([], 'Hi', executeFn))
    ).rejects.toThrow('boom')

    const tool = finishedSpan('tool:get_hacker_news_briefing')
    expect(tool!.attributes['langfuse.observation.level']).toBe('ERROR')
  })

  it('nests tool spans under an active parent observation', async () => {
    const executeFn: FunctionExecutor = vi.fn().mockResolvedValue({ stories: [] })
    await startActiveObservation('chat', async () => {
      await collect(
        new AgentLoop(toolTurn(), { webSearch: false }).chatStream([], 'Brief me', executeFn)
      )
    })

    const root = finishedSpan('chat')!
    const child = finishedSpan('tool:get_hacker_news_briefing')!
    expect(child.spanContext().traceId).toBe(root.spanContext().traceId)
    expect(child.parentSpanContext?.spanId).toBe(root.spanContext().spanId)
  })
})
