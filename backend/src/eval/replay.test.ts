import { describe, expect, it, vi } from 'vitest'
import { ScriptedAdapter } from '../core/testing/ScriptedAdapter'
import { SUGGESTION_TIMEOUT_MS } from '../core/suggestions'
import type { StructuredRequest } from '../core/model'
import type { OutputMode } from '../ui/outputMode'
import type { ModePrompt } from './evalTurn'
import type { EvalRecord } from './summarize'
import { replayAll, replayCalls, replayEstimateUsd, replaySpentUsd, replaySummary } from './replay'
import type { ReplayResult } from './replay'

const prompts: ModePrompt[] = [
  { id: 'P01', category: 'table', text: 'Compare rents', uiSuited: true },
  { id: 'P02', category: 'chat', text: 'Say hi', uiSuited: false },
]

const models = { title: 'title-model', suggestions: 'suggestion-model' }

function record(id: string, mode: OutputMode, extra: Partial<EvalRecord> = {}): EvalRecord {
  return {
    id,
    mode,
    run: 'r1',
    metrics: null,
    items: [],
    message: { content: `reply to ${id}`, parts: [] },
    ...extra,
  }
}

function adapterAnswering(answer: (req: StructuredRequest) => Promise<unknown>): ScriptedAdapter {
  return new ScriptedAdapter([], answer)
}

function result(overrides: Partial<ReplayResult>): ReplayResult {
  return {
    id: 'P01',
    mode: 'tools',
    run: 'r1',
    purpose: 'title',
    model: 'title-model',
    valid: true,
    output: 'T',
    ...overrides,
  }
}

describe('replayCalls', () => {
  it('sends one title and one suggestion request per final turn, built as production builds them', () => {
    const calls = replayCalls([record('P01', 'tools')], prompts, ['tools'])
    expect(calls.map((c) => [c.id, c.purpose])).toEqual([
      ['P01', 'title'],
      ['P01', 'suggestions'],
    ])
    expect(calls[0].request.prompt).toContain('"Compare rents"')
    expect(calls[1].request.prompt).toContain('User: Compare rents\nAssistant: reply to P01')
  })

  it('skips turns that errored or left no reply, and turns of other modes', () => {
    const calls = replayCalls(
      [
        record('P01', 'tools', { error: 'ApiError' }),
        record('P02', 'tools', { message: { content: '  ', parts: [] } }),
        record('P01', 'openui'),
      ],
      prompts,
      ['tools']
    )
    expect(calls).toEqual([])
  })

  it('refuses a record whose prompt is no longer in modePrompts.json', () => {
    expect(() => replayCalls([record('P99', 'tools')], prompts, ['tools'])).toThrow(
      'Record P99 tools r1 has no prompt in modePrompts.json'
    )
  })
})

describe('replayAll', () => {
  const calls = replayCalls([record('P01', 'tools')], prompts, ['tools'])

  it('keeps the shown title and suggestions, the model and the usage of each call', async () => {
    const adapter = adapterAnswering(async (req) => {
      req.onUsage?.({ input: 1500, output: 20 })
      return req.purpose === 'title' ? { title: '  Rents  ' } : { suggestions: ['More', 'More'] }
    })
    const { results, stoppedBy } = await replayAll(adapter, calls, models)
    expect(stoppedBy).toBeUndefined()
    expect(results).toEqual([
      result({ output: 'Rents', usage: { input: 1500, output: 20 } }),
      result({
        purpose: 'suggestions',
        model: 'suggestion-model',
        output: ['More'],
        usage: { input: 1500, output: 20 },
      }),
    ])
  })

  it('counts a wrong shape or unparsable JSON as invalid and goes on', async () => {
    const adapter = adapterAnswering(async (req) => {
      if (req.purpose === 'title') return { name: 'x' }
      throw new SyntaxError('Unexpected token')
    })
    const { results } = await replayAll(adapter, calls, models)
    expect(results.map((r) => [r.valid, r.output, r.error])).toEqual([
      [false, '', undefined],
      [false, null, 'SyntaxError'],
    ])
  })

  it('aborts a suggestion call at the production timeout and records it as an error', async () => {
    vi.useFakeTimers()
    try {
      const adapter = adapterAnswering((req) =>
        req.purpose === 'title'
          ? Promise.resolve({ title: 'T' })
          : new Promise((_resolve, reject) => {
              req.signal?.addEventListener('abort', () => reject(new Error('aborted')), {
                once: true,
              })
            })
      )
      const replay = replayAll(adapter, calls, models)
      await vi.advanceTimersByTimeAsync(SUGGESTION_TIMEOUT_MS)
      const { results } = await replay
      expect(results[1]).toMatchObject({
        purpose: 'suggestions',
        valid: false,
        output: null,
        error: 'SuggestionTimeout',
      })
      expect(adapter.structuredRequests[0].signal).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops at a 402 or 429, when the key is out of credit or rate-limited', async () => {
    const quota = Object.assign(new Error('quota'), { status: 429 })
    const adapter = adapterAnswering(async () => {
      throw quota
    })
    const { results, stoppedBy } = await replayAll(adapter, calls, models)
    expect(results).toHaveLength(1)
    expect(stoppedBy).toMatchObject({ purpose: 'title', errorStatus: 429 })
  })
})

describe('replaySummary', () => {
  it('counts calls, valid answers and errors per purpose and model', () => {
    expect(
      replaySummary([
        result({}),
        result({ valid: false, output: '' }),
        result({ purpose: 'suggestions', model: 'suggestion-model', output: ['A'] }),
        result({
          purpose: 'suggestions',
          model: 'suggestion-model',
          valid: false,
          output: null,
          error: 'SyntaxError',
        }),
      ])
    ).toEqual([
      { purpose: 'title', model: 'title-model', calls: 2, valid: 1, errors: 0 },
      { purpose: 'suggestions', model: 'suggestion-model', calls: 2, valid: 1, errors: 1 },
    ])
  })
})

describe('replay cost', () => {
  it('estimates each call at 1,500 / 100 tokens expected and 2,000 / 1,000 high, at $1.50 / $7.50', () => {
    const estimate = replayEstimateUsd(100)
    expect(estimate.expected).toBeCloseTo(0.3)
    expect(estimate.high).toBeCloseTo(1.05)
  })

  it('prices real usage, and a call without usage at the high rate', () => {
    expect(
      replaySpentUsd([
        result({ usage: { input: 1000, output: 100, reasoning: 100 } }),
        result({ valid: false, output: null, error: 'SyntaxError' }),
      ])
    ).toBeCloseTo(0.0015 + 0.0015 + 0.0105)
  })
})
