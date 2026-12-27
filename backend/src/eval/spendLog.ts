import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const TOKYO_MONTH = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tokyo',
  year: 'numeric',
  month: '2-digit',
})

export function spendLogPath(env: NodeJS.ProcessEnv, home: string): string {
  return env.EVAL_SPEND_LOG ?? join(home, '.corgi-eval', 'spend.tsv')
}

export function monthOf(at: Date): string {
  return TOKYO_MONTH.format(at).slice(0, 7)
}

function parseLine(line: string, number: number): { at: Date; usd: number } {
  const [time, amount] = line.split('\t')
  const at = new Date(time)
  const usd = Number(amount)
  if (Number.isNaN(at.getTime()) || amount === undefined || !Number.isFinite(usd)) {
    throw new Error(
      `Spend log line ${number} is not "<ISO time>\\t<USD>\\t<run folder>"; fix it before running`
    )
  }
  return { at, usd }
}

export function monthSpentUsd(log: string, month: string): number {
  return log
    .split('\n')
    .map((line, index) => ({ line, number: index + 1 }))
    .filter(({ line }) => line.trim() !== '')
    .map(({ line, number }) => parseLine(line, number))
    .filter(({ at }) => monthOf(at) === month)
    .reduce((sum, { usd }) => sum + usd, 0)
}

export function readSpendLog(path: string): string {
  return existsSync(path) ? readFileSync(path, 'utf8') : ''
}

export function appendSpend(path: string, at: Date, usd: number, runDir: string): void {
  mkdirSync(dirname(path), { recursive: true })
  appendFileSync(path, `${at.toISOString()}\t${usd.toFixed(4)}\t${runDir}\n`)
}
