import type { ChartProps } from '@shared-ui/catalog'
import { COLORS, DASHES, SHAPES, isOpenShape, markerPath } from './chartStyle'
import type { Plot } from './chartStyle'
import { positionGroups } from './chartScale'

const MAX_MARKED_POINTS = 40

interface Props {
  props: ChartProps
  plot: Plot
  xs: number[]
  onSelect: (indexes: number[]) => void
}

function hitBounds(xs: number[], i: number, plot: Plot): [number, number] {
  if (xs.length === 1) return [plot.left, plot.right]
  const before = i > 0 ? (xs[i - 1] + xs[i]) / 2 : xs[i] - (xs[i + 1] - xs[i]) / 2
  const after = i < xs.length - 1 ? (xs[i] + xs[i + 1]) / 2 : xs[i] + (xs[i] - xs[i - 1]) / 2
  return [Math.min(before, after), Math.max(before, after)]
}

function isolated(values: (number | null)[], i: number): boolean {
  return (values[i - 1] ?? null) === null && (values[i + 1] ?? null) === null
}

function segments(values: (number | null)[]): number[][] {
  const runs: number[][] = [[]]
  values.forEach((value, i) => {
    if (value === null) runs.push([])
    else runs[runs.length - 1].push(i)
  })
  return runs.filter((run) => run.length > 0)
}

export default function LineChart({ props, plot, xs, onSelect }: Props) {
  const count = props.x.values.length
  const xAt = (i: number) => xs[i]
  const marked = count <= MAX_MARKED_POINTS
  const groups = positionGroups(xs)
  const centers = groups.map((group) => xs[group[0]])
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
            {series.values.flatMap((value, i) =>
              value === null || !(marked || isolated(series.values, i))
                ? []
                : [
                    <path
                      key={i}
                      data-testid="chart-marker"
                      data-shape={shape}
                      d={markerPath(shape, xAt(i), pointY(i), 4)}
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
      {groups.map((group, g) => {
        const [from, to] = hitBounds(centers, g, plot)
        return (
          <rect
            key={group[0]}
            data-testid="chart-hit"
            x={from}
            y={plot.top}
            width={to - from}
            height={plot.bottom - plot.top}
            fill="transparent"
            onClick={() => onSelect(group)}
          />
        )
      })}
    </g>
  )
}
