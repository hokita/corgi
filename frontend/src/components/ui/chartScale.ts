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

const grouped = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })

export function formatValue(value: number | null, unit: string | null): string {
  if (value === null) return 'no value'
  const number = grouped.format(value)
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
