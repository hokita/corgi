import type { ChartProps } from '@shared-ui/catalog'
import { seriesFill } from './chartStyle'
import type { Plot } from './chartStyle'

interface Props {
  props: ChartProps
  plot: Plot
  patternId: string
  onSelect: (indexes: number[]) => void
}

export default function BarChart({ props, plot, patternId, onSelect }: Props) {
  const count = props.x.values.length
  const band = (plot.right - plot.left) / count
  const zero = plot.y(0)
  const stacked = props.stacked === true
  const barWidth = stacked ? band * 0.6 : (band * 0.8) / props.series.length
  const bars = props.x.values.flatMap((_, i) => {
    let up = 0
    let down = 0
    return props.series.flatMap((series, s) => {
      const value = series.values[i]
      if (value === null) return []
      const base = stacked ? (value >= 0 ? up : down) : 0
      if (stacked && value >= 0) up += value
      if (stacked && value < 0) down += value
      const from = plot.y(base)
      const to = plot.y(base + value)
      const x = stacked
        ? plot.left + band * i + (band - barWidth) / 2
        : plot.left + band * i + band * 0.1 + barWidth * s
      return [
        <rect
          key={`${i}-${s}`}
          data-testid="chart-bar"
          x={x}
          y={Math.min(from, to)}
          width={Math.max(barWidth - 0.5, 0.5)}
          height={Math.max(Math.abs(to - from), 0.5)}
          fill={seriesFill(patternId, s)}
        >
          <title>{`${series.label}: ${value}`}</title>
        </rect>,
      ]
    })
  })
  return (
    <g>
      {bars}
      <line x1={plot.left} x2={plot.right} y1={zero} y2={zero} stroke="#9ca3af" />
      {props.x.values.map((_, i) => (
        <rect
          key={i}
          data-testid="chart-hit"
          x={plot.left + band * i}
          y={plot.top}
          width={band}
          height={plot.bottom - plot.top}
          fill="transparent"
          onClick={() => onSelect([i])}
        />
      ))}
    </g>
  )
}
