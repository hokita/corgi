import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentLoop } from './AgentLoop'
import type { AgentLoopOptions } from './AgentLoop'
import { ScriptedAdapter, stepEnd, text } from './testing/ScriptedAdapter'
import { openUILibraryFormat } from '../ui/formats/openuiLibrary'
import { a2uiAgentFormat } from '../ui/formats/a2uiAgent'
import type { OutputMode } from '../ui/outputMode'
import { ANSWER_PRINCIPLES } from '../prompts/chat'

const options: AgentLoopOptions = {
  webSearch: true,
  maxSteps: 5,
  uiComponents: ['table', 'chart', 'diagram', 'sequence', 'flashcards'],
  formats: { openui: openUILibraryFormat, a2ui: a2uiAgentFormat },
}

const SNAPSHOT_FILES: Record<OutputMode, string> = {
  tools: 'tools',
  openui: 'openui-library',
  a2ui: 'a2ui-basic',
}

const MODES: OutputMode[] = ['tools', 'openui', 'a2ui']

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1
}

async function assembledPrompt(mode: OutputMode): Promise<string> {
  const adapter = new ScriptedAdapter([[text('ok'), stepEnd()]])
  const stream = new AgentLoop(adapter, options).chatStream([], 'hi', vi.fn(), undefined, {
    outputMode: mode,
  })
  for await (const item of stream) void item
  const request = adapter.requests[0]
  const tools = request.tools.map((tool) => `${tool.name}: ${tool.description}`).join('\n')
  return `${request.system}\n\n--- tools ---\n${tools}\n`
}

describe('assembled system prompt', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-27T10:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it.each(MODES)('matches the snapshot in %s mode', async (mode) => {
    await expect(await assembledPrompt(mode)).toMatchFileSnapshot(
      `__snapshots__/prompt.${SNAPSHOT_FILES[mode]}.txt`
    )
  })

  it.each(MODES)('contains the answer principles exactly once in %s mode', async (mode) => {
    const prompt = await assembledPrompt(mode)
    expect(occurrences(prompt, ANSWER_PRINCIPLES)).toBe(1)
    expect(occurrences(prompt, 'How to write answers')).toBe(1)
  })
})
