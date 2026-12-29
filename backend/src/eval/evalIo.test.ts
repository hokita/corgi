import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readRecords, writeJson } from './evalIo'
import { summarize } from './summarize'

const metrics = {
  event: 'genui.turn',
  mode: 'tools',
  requestedMode: 'tools',
  effectiveMode: 'tools',
  steps: 1,
  inputTokens: 10,
  outputTokens: 5,
  reasoningTokens: 0,
  firstTextMs: 100,
  firstUiMs: null,
  totalMs: 200,
  toolRenderCalls: 0,
  toolInvalidCalls: 0,
  blocks: 0,
  rendered: 0,
  fallbacks: 0,
  failureCodes: [],
  overflow: 0,
  nearMissFences: 0,
}

const video = {
  type: 'ui',
  component: 'video',
  version: 1,
  props: { url: 'https://example.com' },
  fallbackText: '',
}

function recordsDir(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'eval-records-'))
  for (const [name, value] of Object.entries(files)) writeJson(join(dir, name), value)
  return dir
}

describe('readRecords', () => {
  it('reads a record whose ui item names a component the app no longer has', () => {
    const dir = recordsDir({
      'P01.tools.r1.json': {
        id: 'P01',
        mode: 'tools',
        run: 'r1',
        metrics,
        items: ['Here:', video],
        message: { content: 'Here:', parts: [] },
      },
    })
    const [record] = readRecords(dir)
    expect(record.items).toEqual([
      'Here:',
      { type: 'unknown_ui', component: 'video', props: { url: 'https://example.com' } },
    ])
    expect(record.message).toEqual({
      content: 'Here:',
      parts: [{ id: expect.any(String), index: 0, type: 'text', text: 'Here:' }],
    })
    const [summary] = summarize([record])
    expect(summary).toMatchObject({ medianContentKinds: 0, unclassifiedComponents: { video: 1 } })
  })

  it('throws, naming the file, for a file that is not an eval record', () => {
    const dir = recordsDir({ 'P02.tools.r1.json': { id: 'P02', items: 'none' } })
    expect(() => readRecords(dir)).toThrow(/P02\.tools\.r1\.json/)
  })

  it('skips the summary file and files that are not JSON', () => {
    const dir = recordsDir({ 'summary.json': [{ mode: 'tools' }] })
    writeFileSync(join(dir, 'notes.txt'), 'not json')
    expect(readRecords(dir)).toEqual([])
  })
})
