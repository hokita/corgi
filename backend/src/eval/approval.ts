const RUN_CAP_CENTS = 600
const MONTH_CAP_CENTS = 3000

function centsUp(usd: number): number {
  return Math.ceil(Math.round(usd * 10_000) / 100)
}

function usd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}

function amount(cents: number): string {
  return (cents / 100).toFixed(2)
}

interface MonthSoFar {
  month: string
  monthSpentUsd: number
}

const TURN_BASIS = 'R1d per-turn median and p95'

interface EstimateInput extends MonthSoFar {
  count: number
  unit?: 'turn' | 'call'
  basis?: string
  expectedUsd: number
  highUsd: number
}

export function estimateLines(input: EstimateInput): string[] {
  const high = centsUp(input.highUsd)
  const spent = centsUp(input.monthSpentUsd)
  const unit = input.unit ?? 'turn'
  const basis = input.basis ?? TURN_BASIS
  return [
    `Estimate: ${input.count} ${input.count === 1 ? unit : `${unit}s`}, ${usd(centsUp(input.expectedUsd))} expected, ${usd(high)} high (${basis} at $1.50 / $7.50 per 1M tokens)`,
    `Month ${input.month}: ${usd(spent)} spent; this run could bring it to ${usd(spent + high)} of ${usd(MONTH_CAP_CENTS)}`,
  ]
}

export function refusal(
  input: MonthSoFar & { highUsd: number; approveUsd?: number }
): string | undefined {
  const high = centsUp(input.highUsd)
  const spent = centsUp(input.monthSpentUsd)
  if (high > RUN_CAP_CENTS) {
    return `Nothing ran: the high estimate ${usd(high)} is above the ${usd(RUN_CAP_CENTS)} per-run cap. Run fewer prompts, modes or runs`
  }
  if (spent + high > MONTH_CAP_CENTS) {
    return `Nothing ran: this run could bring ${input.month} to ${usd(spent + high)}, above the ${usd(MONTH_CAP_CENTS)} monthly cap (${usd(spent)} spent)`
  }
  if (input.approveUsd === undefined) {
    return `Nothing ran. To approve this estimate, rerun with --approve-usd ${amount(high)}`
  }
  const approved = Math.round(input.approveUsd * 100)
  if (approved < high) {
    return `Nothing ran: --approve-usd ${amount(approved)} is below the high estimate ${usd(high)}. Rerun with --approve-usd ${amount(high)}`
  }
  return undefined
}
