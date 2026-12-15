import type { ChartProps } from '../../ui/catalog'
import { COLORS, DASHES, SHAPES, isOpenShape, markerPath } from './chartStyle'
import type { Plot } from './chartStyle'

const MAX_MARKED_POINTS = 40

interface Props {
  props: ChartProps
  plot: Plot
  onSelect: (index: number) => void
}

function segments(values: (number | null)[]): number[][] {
  const runs: number[][] = [[]]
  values.forEach((value, i) => {
    if (value === null) runs.push([])
    else runs[runs.length - 1].push(i)
  })
  return runs.filter((run) => run.length > 0)
}

export default function LineChart({ props, plot, onSelect }: Props) {
  const count = props.x.values.length
  const step = (plot.right - plot.left) / Math.max(count - 1, 1)
  const xAt = (i: number) => plot.left + step * i
  const marked = count <= MAX_MARKED_POINTS
  return (
    <g>
      {props.series.map((series, s) => {
        const color = COLORS[s]
        const shape = SHAPES[s]
        const pointY = (i: number) => plot.y(series.values[i] ?? 0)
        return (
          <g key={s}>
            {segments(series.values)
              .filter((run) => run.length > 1)
              .map((run) => (
                <path
                  key={run[0]}
                  data-testid="chart-line"
                  d={run.map((i, n) => `${n === 0 ? 'M' : 'L'}${xAt(i)},${pointY(i)}`).join('')}
                  fill="none"
                  stroke={color}
                  strokeWidth={2}
                  strokeDasharray={DASHES[s]}
                />
              ))}
            {marked &&
              series.values.flatMap((value, i) =>
                value === null
                  ? []
                  : [
                      <path
                        key={i}
                        data-testid="chart-marker"
                        data-shape={shape}
                        d={markerPath(shape, xAt(i), pointY(i), 3)}
                        fill={isOpenShape(shape) ? 'none' : color}
                        stroke={color}
                        strokeWidth={1.5}
                      >
                        <title>{`${series.label}: ${value}`}</title>
                      </path>,
                    ]
              )}
          </g>
        )
      })}
      {props.x.values.map((_, i) => (
        <rect
          key={i}
          data-testid="chart-hit"
          x={xAt(i) - step / 2}
          y={plot.top}
          width={step}
          height={plot.bottom - plot.top}
          fill="transparent"
          onClick={() => onSelect(i)}
        />
      ))}
    </g>
  )
}
