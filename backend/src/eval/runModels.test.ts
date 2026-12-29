import { describe, expect, it } from 'vitest'
import { evalSummary, runModels } from './runModels'
import type { EvalModels } from './runModels'
import type { EvalRecord } from './summarize'

function record(models?: EvalModels): EvalRecord {
  return {
    id: 'P01',
    mode: 'tools',
    run: 'r1',
    metrics: null,
    items: [],
    message: { content: '', parts: [] },
    ...(models && { models }),
  }
}

const helium: EvalModels = { chat: 'gemini-helium', suggestions: 'gemini-3.5-flash-lite' }
const flash: EvalModels = { chat: 'gemini-3.6-flash', suggestions: 'gemini-2.5-flash-lite' }

describe('runModels', () => {
  it('returns the models every record ran with', () => {
    expect(runModels([record(helium), record(helium)])).toEqual(helium)
  })

  it('returns undefined for records written before models were recorded', () => {
    expect(runModels([record(), record()])).toBeUndefined()
  })

  it('refuses records from different models, which one summary would blur', () => {
    expect(() => runModels([record(helium), record(flash), record()])).toThrow(
      'Records ran on different models: gemini-helium + gemini-3.5-flash-lite, gemini-3.6-flash + gemini-2.5-flash-lite, unrecorded. Summarize each run folder on its own'
    )
  })
})

describe('evalSummary', () => {
  it('heads the per-mode summary with the models the run used', () => {
    const summary = evalSummary([record(helium)])
    expect(summary.models).toEqual(helium)
    expect(summary.modes.map((m) => m.mode)).toEqual(['tools'])
  })

  it('leaves models out for records written before models were recorded', () => {
    expect(evalSummary([record()])).not.toHaveProperty('models')
  })
})
