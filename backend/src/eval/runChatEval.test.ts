import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ScriptedAdapter, stepEnd, text } from '../core/testing/ScriptedAdapter'
import { readSpendLog } from './spendLog'
import { runEval } from './runChatEval'

const models = { chat: 'gemini-3.6-flash', suggestions: 'gemini-2.5-flash-lite' }
const options = { webSearch: false, maxSteps: 1 }

let root: string
let logPath: string
let adaptersBuilt: number

function answering(): () => ScriptedAdapter {
  return () => {
    adaptersBuilt++
    return new ScriptedAdapter(
      [[text('Tokyo is dearest.'), stepEnd('complete', { usage: { input: 10_000, output: 100 } })]],
      async (req) => {
        req.onUsage?.({ input: 1000, output: 100 })
        return { suggestions: ['Osaka?'] }
      }
    )
  }
}

function command(overrides: { gridFile?: string; approveUsd?: number } = {}) {
  return {
    kind: 'run' as const,
    modes: ['tools' as const],
    runs: 1,
    promptIds: ['P01'],
    outDir: join(root, 'out'),
    gridFile: overrides.gridFile ?? join(root, 'grid.json'),
    models,
    ...(overrides.approveUsd !== undefined && { approveUsd: overrides.approveUsd }),
  }
}

function spendLines(): string[] {
  return readSpendLog(logPath).split('\n').filter(Boolean)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'chat-eval-'))
  logPath = join(root, 'spend.tsv')
  adaptersBuilt = 0
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  process.exitCode = undefined
})

describe('runEval', () => {
  it('builds no adapter and logs no spend without --approve-usd', async () => {
    await runEval(command(), options, { logPath, adapter: answering() })
    expect(adaptersBuilt).toBe(0)
    expect(spendLines()).toEqual([])
    expect(process.exitCode).toBe(2)
  })

  it('appends one spend line for an approved run', async () => {
    await runEval(command({ approveUsd: 1 }), options, { logPath, adapter: answering() })
    expect(adaptersBuilt).toBe(1)
    const lines = spendLines()
    expect(lines).toHaveLength(1)
    expect(lines[0].split('\t').slice(1)).toEqual(['0.0159', join(root, 'out')])
  })

  it('still appends one spend line when writing the grid throws after the turns', async () => {
    const taken = join(root, 'taken')
    writeFileSync(taken, 'not a folder')
    await expect(
      runEval(command({ gridFile: join(taken, 'grid.json'), approveUsd: 1 }), options, {
        logPath,
        adapter: answering(),
      })
    ).rejects.toThrow()
    const lines = spendLines()
    expect(lines).toHaveLength(1)
    expect(lines[0].split('\t')[1]).toBe('0.0159')
  })

  it('records the turn metrics without going through console.info', async () => {
    const info = vi.spyOn(console, 'info')
    await runEval(command({ approveUsd: 1 }), options, { logPath, adapter: answering() })
    expect(info).not.toHaveBeenCalled()
    const [file] = readdirSync(join(root, 'out')).filter((name) => name.startsWith('P01.'))
    const record = JSON.parse(readFileSync(join(root, 'out', file), 'utf8'))
    expect(record.metrics).toMatchObject({ event: 'genui.turn', steps: 1, requestedMode: 'tools' })
  })
})
