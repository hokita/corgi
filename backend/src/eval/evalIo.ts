import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { ModelAdapter } from '../core/model'
import { estimateLines, refusal } from './approval'
import { monthOf, monthSpentUsd, readSpendLog } from './spendLog'
import { parseEvalRecord } from './evalRecord'
import type { EvalRecord } from './summarize'

export const SUMMARY_FILE = 'summary.json'
export const REFUSED_EXIT = 2
export const STOPPED_EXIT = 3

export function apiKey(): string {
  const key = process.env.GEMINI_API_KEY
  if (!key) throw new Error('GEMINI_API_KEY is not set')
  return key
}

export function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(value, null, 1) + '\n')
}

export function readRecords(outDir: string): EvalRecord[] {
  return readdirSync(outDir)
    .filter((file) => file.endsWith('.json') && file !== SUMMARY_FILE)
    .map((file) => parseEvalRecord(JSON.parse(readFileSync(join(outDir, file), 'utf8')), file))
}

export interface PaidRun {
  logPath: string
  adapter: () => ModelAdapter
}

type Estimate = Omit<Parameters<typeof estimateLines>[0], 'month' | 'monthSpentUsd'>

export function approvedSpend(logPath: string, estimate: Estimate, approveUsd?: number): boolean {
  const month = monthOf(new Date())
  const monthSoFar = { month, monthSpentUsd: monthSpentUsd(readSpendLog(logPath), month) }
  for (const line of estimateLines({ ...monthSoFar, ...estimate })) console.log(line)
  const refused = refusal({
    ...monthSoFar,
    highUsd: estimate.highUsd,
    ...(approveUsd !== undefined && { approveUsd }),
  })
  if (refused) console.error(refused)
  return refused === undefined
}
