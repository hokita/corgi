import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { appendSpend, monthOf, monthSpentUsd, readSpendLog, spendLogPath } from './spendLog'

describe('spendLogPath', () => {
  it('keeps one log in the home folder so every worktree adds to the same month', () => {
    expect(spendLogPath({}, '/home/me')).toBe('/home/me/.corgi-eval/spend.tsv')
  })

  it('uses EVAL_SPEND_LOG when set', () => {
    expect(spendLogPath({ EVAL_SPEND_LOG: '/tmp/s.tsv' }, '/home/me')).toBe('/tmp/s.tsv')
  })
})

describe('monthOf', () => {
  it('uses the calendar month in Asia/Tokyo', () => {
    expect(monthOf(new Date('2026-12-31T14:59:00Z'))).toBe('2026-12')
    expect(monthOf(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01')
  })
})

describe('monthSpentUsd', () => {
  const log = [
    '2026-11-30T10:00:00.000Z\t1.50\teval-out/a',
    '2026-12-01T10:00:00.000Z\t0.25\teval-out/b',
    '',
    '2026-12-20T10:00:00.000Z\t3.00\teval-out/c',
  ].join('\n')

  it('sums the runs logged in that month', () => {
    expect(monthSpentUsd(log, '2026-12')).toBeCloseTo(3.25)
    expect(monthSpentUsd(log, '2026-11')).toBeCloseTo(1.5)
    expect(monthSpentUsd('', '2026-12')).toBe(0)
  })

  it('refuses a malformed line instead of undercounting the month', () => {
    expect(() => monthSpentUsd('2026-12-01T10:00:00.000Z\tabc\tx', '2026-12')).toThrow(
      'Spend log line 1 is not "<ISO time>\\t<USD>\\t<run folder>"; fix it before running'
    )
    expect(() => monthSpentUsd('not a date\t1\tx', '2026-12')).toThrow(/line 1/)
  })
})

describe('readSpendLog and appendSpend', () => {
  it('reads a missing log as empty and appends one line per run', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'spend-')), 'nested', 'spend.tsv')
    expect(readSpendLog(path)).toBe('')
    appendSpend(path, new Date('2026-12-27T01:00:00Z'), 0.123456, 'eval-out/x')
    appendSpend(path, new Date('2026-12-27T02:00:00Z'), 0.5, 'eval-out/y')
    expect(readFileSync(path, 'utf8')).toBe(
      '2026-12-27T01:00:00.000Z\t0.1235\teval-out/x\n2026-12-27T02:00:00.000Z\t0.5000\teval-out/y\n'
    )
    expect(monthSpentUsd(readSpendLog(path), '2026-12')).toBeCloseTo(0.6235)
  })
})
