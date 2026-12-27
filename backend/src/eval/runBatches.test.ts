import { describe, expect, it, vi } from 'vitest'
import { runBatches } from './runBatches'
import type { EvalRecord } from './summarize'

function record(id: string, errorStatus?: number): EvalRecord {
  return {
    id,
    mode: 'openui',
    run: 'r1',
    metrics: null,
    items: [],
    message: { content: '', parts: [] },
    ...(errorStatus !== undefined && { error: 'ApiError', errorStatus }),
  }
}

describe('runBatches', () => {
  it('runs every batch in order and hands each one over as it finishes', async () => {
    const seen: string[][] = []
    const outcome = await runBatches(
      [async () => [record('P01')], async () => [record('P02')]],
      (records) => seen.push(records.map((r) => r.id))
    )
    expect(seen).toEqual([['P01'], ['P02']])
    expect(outcome).toEqual({ records: [record('P01'), record('P02')] })
  })

  it.each([402, 429])('stops after the batch where a turn got HTTP %i', async (status) => {
    const third = vi.fn(async () => [record('P03')])
    const refused = record('P02', status)
    const outcome = await runBatches(
      [async () => [record('P01')], async () => [record('P02b'), refused], third],
      () => undefined
    )
    expect(third).not.toHaveBeenCalled()
    expect(outcome).toEqual({
      records: [record('P01'), record('P02b'), refused],
      stoppedBy: refused,
    })
  })

  it('keeps going after other errors', async () => {
    const outcome = await runBatches(
      [async () => [record('P01', 500)], async () => [record('P02')]],
      () => undefined
    )
    expect(outcome.stoppedBy).toBeUndefined()
    expect(outcome.records).toHaveLength(2)
  })
})
