import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ScriptedAdapter } from '../core/testing/ScriptedAdapter'
import { readSpendLog } from './spendLog'
import { runReplay } from './runReplay'
import type { EvalRecord } from './summarize'
import type { OutputMode } from '../ui/outputMode'

const models = { title: 'gemini-3.5-flash-lite', suggestions: 'gemini-2.5-flash-lite' }

const storedTurn: EvalRecord = {
  id: 'P01',
  mode: 'tools',
  run: 'r1',
  metrics: null,
  items: [],
  message: { content: 'Tokyo is dearest.', parts: [] },
}

let root: string
let inDir: string
let logPath: string
let adaptersBuilt: number

function answering(): () => ScriptedAdapter {
  return () => {
    adaptersBuilt++
    return new ScriptedAdapter([], async (req) => {
      req.onUsage?.({ input: 10_000, output: 100 })
      return req.purpose === 'title' ? { title: 'Rents' } : { suggestions: ['Osaka?'] }
    })
  }
}

function command(overrides: { outDir?: string; approveUsd?: number; modes?: OutputMode[] } = {}) {
  return {
    kind: 'replay' as const,
    inDir,
    outDir: overrides.outDir ?? join(root, 'out'),
    modes: overrides.modes ?? ['tools'],
    models,
    ...(overrides.approveUsd !== undefined && { approveUsd: overrides.approveUsd }),
  }
}

function spendLines(): string[] {
  return readSpendLog(logPath).split('\n').filter(Boolean)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'replay-'))
  inDir = join(root, 'run')
  mkdirSync(inDir)
  writeFileSync(join(inDir, 'P01.tools.r1.json'), JSON.stringify(storedTurn))
  logPath = join(root, 'spend.tsv')
  adaptersBuilt = 0
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  process.exitCode = undefined
})

describe('runReplay', () => {
  it('builds no adapter and logs no spend without --approve-usd', async () => {
    await runReplay(command(), { logPath, adapter: answering() })
    expect(adaptersBuilt).toBe(0)
    expect(spendLines()).toEqual([])
    expect(process.exitCode).toBe(2)
  })

  it('stops before the gate when no stored turn matches --modes', async () => {
    await expect(
      runReplay(command({ modes: ['openui', 'a2ui'], approveUsd: 1 }), {
        logPath,
        adapter: answering(),
      })
    ).rejects.toThrow(`No turns to replay in ${inDir} for modes openui,a2ui`)
    expect(console.log).not.toHaveBeenCalled()
    expect(adaptersBuilt).toBe(0)
    expect(spendLines()).toEqual([])
  })

  it('appends one spend line for an approved run, priced from the reported usage', async () => {
    const outDir = join(root, 'out')
    await runReplay(command({ approveUsd: 1 }), { logPath, adapter: answering() })
    expect(adaptersBuilt).toBe(1)
    const lines = spendLines()
    expect(lines).toHaveLength(1)
    expect(lines[0].split('\t').slice(1)).toEqual(['0.0043', outDir])
  })

  it('still appends one spend line when writing the output throws after the calls', async () => {
    const outDir = join(root, 'taken')
    writeFileSync(outDir, 'not a folder')
    await expect(
      runReplay(command({ outDir, approveUsd: 1 }), { logPath, adapter: answering() })
    ).rejects.toThrow()
    const lines = spendLines()
    expect(lines).toHaveLength(1)
    expect(lines[0].split('\t')[1]).toBe('0.0043')
    expect(readFileSync(outDir, 'utf8')).toBe('not a folder')
  })
})
