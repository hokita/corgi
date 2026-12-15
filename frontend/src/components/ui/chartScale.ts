import type { ChartProps } from '../../ui/catalog'

const STEPS = [1, 2, 5, 10]

function widened(min: number, max: number): [number, number] {
  if (max > min) return [min, max]
  const pad = Math.max(Math.abs(min) * 0.1, 1)
  return [min - pad, max + pad]
}

export function niceTicks(min: number, max: number, count = 5): number[] {
  const [low, high] = widened(min, max)
  const raw = (high - low) / count
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = magnitude * (STEPS.find((s) => s * magnitude >= raw) ?? 10)
  const start = Math.floor(low / step) * step
  const end = Math.ceil(high / step) * step
  const ticks: number[] = []
  for (let i = 0; start + i * step <= end + step / 2; i++) {
    const tick = start + i * step
    if (ticks.length === 0 || tick > ticks[ticks.length - 1]) ticks.push(tick)
  }
  return ticks.length >= 2 ? ticks : [low, high]
}

export function valueRange(props: ChartProps): [number, number] {
  const values: number[] = []
  if (props.kind === 'bar' && props.stacked) {
    props.x.values.forEach((_, i) => {
      const column = props.series.map((s) => s.values[i] ?? 0)
      values.push(column.filter((v) => v > 0).reduce((a, b) => a + b, 0))
      values.push(column.filter((v) => v < 0).reduce((a, b) => a + b, 0))
    })
  } else {
    for (const series of props.series) {
      for (const value of series.values) if (value !== null) values.push(value)
    }
  }
  if (props.kind === 'bar') values.push(0)
  return [Math.min(...values), Math.max(...values)]
}

export function labelIndexes(count: number, max = 6): number[] {
  if (count <= max) return Array.from({ length: count }, (_, i) => i)
  const step = Math.ceil(count / max)
  return Array.from({ length: Math.ceil(count / step) }, (_, i) => i * step)
}

const MAX_TICK_LABEL = 9
const COMPACT = [0, 1, 2, 3].map(
  (digits) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: digits })
)

const SCIENTIFIC = [0, 1, 2, 3].map(
  (digits) =>
    new Intl.NumberFormat('en-US', { notation: 'scientific', maximumFractionDigits: digits })
)

function plain(fractionDigits: number): Intl.NumberFormat {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: fractionDigits })
}

function allDistinct(labels: string[]): boolean {
  return new Set(labels).size === labels.length
}

function decimalsFor(step: number): number {
  return step >= 1 ? 0 : Math.min(12, Math.ceil(-Math.log10(step) - 1e-9))
}

export interface AxisLabels {
  labels: string[]
  caption?: string
}

function fits(labels: string[]): boolean {
  return labels.every((label) => label.length <= MAX_TICK_LABEL)
}

export function tickLabels(ticks: number[]): AxisLabels {
  for (const format of COMPACT) {
    const labels = ticks.map((tick) => format.format(tick))
    if (allDistinct(labels) && fits(labels)) return { labels }
  }
  const step = ticks.length > 1 ? (ticks[ticks.length - 1] - ticks[0]) / (ticks.length - 1) : 1
  const digits = plain(decimalsFor(step))
  const labels = ticks.map((tick) => digits.format(tick))
  if (allDistinct(labels) && fits(labels)) return { labels }
  for (const format of SCIENTIFIC) {
    const scientific = ticks.map((tick) => format.format(tick))
    if (allDistinct(scientific) && fits(scientific)) return { labels: scientific }
  }
  const offsets = ticks.map((_, i) => `+${digits.format(i * step)}`)
  const baseline = digits.format(ticks[0])
  if (baseline.length <= MAX_TICK_LABEL) return { labels: [baseline, ...offsets.slice(1)] }
  return { labels: offsets, caption: `Offsets from ${baseline}` }
}

function significantDecimals(value: number): number {
  const size = Math.abs(value)
  if (size === 0 || size >= 1) return 2
  return Math.min(20, Math.ceil(-Math.log10(size)) + 2)
}

const SCIENTIFIC_BELOW = 1e-6
const SCIENTIFIC_VALUE = new Intl.NumberFormat('en-US', {
  notation: 'scientific',
  maximumSignificantDigits: 3,
})

function formatNumber(value: number): string {
  if (value !== 0 && Math.abs(value) < SCIENTIFIC_BELOW) return SCIENTIFIC_VALUE.format(value)
  return plain(significantDecimals(value)).format(value)
}

export function formatValue(value: number | null, unit: string | null): string {
  if (value === null) return 'no value'
  const number = formatNumber(value)
  if (!unit) return number
  return unit === '%' ? `${number}%` : `${number} ${unit}`
}

export function formatX(value: string | number): string {
  return String(value)
}

function timeValue(value: string | number): number {
  return typeof value === 'number' ? value : Date.parse(value)
}

function timesOf(props: ChartProps): number[] | undefined {
  if (props.x.type !== 'time') return undefined
  const times = props.x.values.map(timeValue)
  return times.every(Number.isFinite) ? times : undefined
}

export function chronological(props: ChartProps): ChartProps {
  const times = timesOf(props)
  if (!times) return props
  const order = times.map((_, i) => i).sort((a, b) => times[a] - times[b])
  return {
    ...props,
    x: { ...props.x, values: order.map((i) => props.x.values[i]) },
    series: props.series.map((series) => ({
      ...series,
      values: order.map((i) => series.values[i]),
    })),
  }
}

export function xPositions(props: ChartProps, left: number, right: number): number[] {
  const values = props.x.values
  const width = right - left
  if (props.kind === 'bar') return values.map((_, i) => left + (width / values.length) * (i + 0.5))
  const even = values.map((_, i) => left + (width / Math.max(values.length - 1, 1)) * i)
  const times = timesOf(props)
  if (!times) return even
  const min = Math.min(...times)
  const max = Math.max(...times)
  if (max === min) return even
  return times.map((t) => left + ((t - min) / (max - min)) * width)
}

export function positionGroups(xs: number[]): number[][] {
  const groups = new Map<number, number[]>()
  xs.forEach((x, i) => groups.set(x, [...(groups.get(x) ?? []), i]))
  return [...groups.entries()].sort(([a], [b]) => a - b).map(([, indexes]) => indexes)
}

const X_LABEL_CHAR_WIDTH = 5.2
const X_LABEL_GAP = 6
const MAX_X_LABEL = 16

export interface XLabel {
  index: number
  x: number
  text: string
}

function shortLabel(value: string | number): string {
  const text = String(value)
  return text.length > MAX_X_LABEL ? `${text.slice(0, MAX_X_LABEL - 1)}…` : text
}

export function xLabelPlan(
  values: (string | number)[],
  positions: number[],
  viewWidth: number
): XLabel[] {
  const kept: XLabel[] = []
  for (const index of labelIndexes(values.length)) {
    const text = shortLabel(values[index])
    const half = (text.length * X_LABEL_CHAR_WIDTH) / 2
    const x = Math.min(Math.max(positions[index], half), viewWidth - half)
    const previous = kept[kept.length - 1]
    const previousRight = previous
      ? previous.x + (previous.text.length * X_LABEL_CHAR_WIDTH) / 2
      : -Infinity
    if (x - half >= previousRight + X_LABEL_GAP) kept.push({ index, x, text })
  }
  return kept
}
