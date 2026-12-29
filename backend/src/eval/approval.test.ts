import { describe, expect, it } from 'vitest'
import { estimateLines, refusal } from './approval'

const month = '2026-12'

describe('estimateLines', () => {
  it('prints the turns, the expected and high cost on the given basis, and the month so far', () => {
    expect(
      estimateLines({
        count: 6,
        basis: 'R1d per-turn median and p95, gemini-helium at $1.50 / $7.50 per 1M tokens',
        expectedUsd: 0.2028,
        highUsd: 0.3282,
        month,
        monthSpentUsd: 20.27,
      })
    ).toEqual([
      'Estimate: 6 turns, $0.21 expected, $0.33 high (R1d per-turn median and p95, gemini-helium at $1.50 / $7.50 per 1M tokens)',
      'Month 2026-12: $20.27 spent; this run could bring it to $20.60 of $30.00',
    ])
  })

  it('says turn for a single turn', () => {
    const [first] = estimateLines({
      count: 1,
      basis: 'R1d',
      expectedUsd: 0.0319,
      highUsd: 0.0558,
      month,
      monthSpentUsd: 0,
    })
    expect(first).toMatch(/^Estimate: 1 turn, \$0\.04 expected, \$0\.06 high/)
  })
})

describe('estimateLines for a replay', () => {
  it('counts calls and names the replay basis', () => {
    const [first] = estimateLines({
      count: 66,
      unit: 'call',
      basis: '1,500 / 100 tokens per call expected, 2,000 / 1,000 high',
      expectedUsd: 0.198,
      highUsd: 0.693,
      month,
      monthSpentUsd: 0,
    })
    expect(first).toBe(
      'Estimate: 66 calls, $0.20 expected, $0.70 high (1,500 / 100 tokens per call expected, 2,000 / 1,000 high)'
    )
  })
})

describe('refusal', () => {
  const base = { highUsd: 0.3282, month, monthSpentUsd: 0 }

  it('refuses without an approved amount and says how to approve this estimate', () => {
    expect(refusal(base)).toBe(
      'Nothing ran. To approve this estimate, rerun with --approve-usd 0.33'
    )
  })

  it('refuses an approved amount below the high estimate', () => {
    expect(refusal({ ...base, approveUsd: 0.32 })).toBe(
      'Nothing ran: --approve-usd 0.32 is below the high estimate $0.33. Rerun with --approve-usd 0.33'
    )
  })

  it('accepts the printed high estimate as the approval', () => {
    expect(refusal({ ...base, approveUsd: 0.33 })).toBeUndefined()
    expect(refusal({ ...base, highUsd: 0.33, approveUsd: 0.33 })).toBeUndefined()
  })

  it('refuses a run whose high estimate is above $6, even when approved', () => {
    expect(refusal({ ...base, highUsd: 6.01, approveUsd: 7 })).toBe(
      'Nothing ran: the high estimate $6.01 is above the $6.00 per-run cap. Run fewer prompts, modes or runs'
    )
    expect(refusal({ ...base, highUsd: 6, approveUsd: 6 })).toBeUndefined()
  })

  it('refuses a run that could take the month past $30', () => {
    expect(refusal({ highUsd: 5.54, approveUsd: 5.54, month, monthSpentUsd: 25 })).toBe(
      'Nothing ran: this run could bring 2026-12 to $30.54, above the $30.00 monthly cap ($25.00 spent)'
    )
    expect(
      refusal({ highUsd: 5.54, approveUsd: 5.54, month, monthSpentUsd: 24.46 })
    ).toBeUndefined()
  })
})
