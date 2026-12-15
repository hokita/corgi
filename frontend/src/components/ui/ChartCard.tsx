import { useId, useState } from 'react'
import { chartAsTable } from '../../ui/catalog'
import type { ChartProps } from '../../ui/catalog'
import BarChart from './BarChart'
import LineChart from './LineChart'
import TableCard from './TableCard'
import { formatValue, labelIndexes, niceTicks, valueRange } from './chartScale'
import {
  COLORS,
  DASHES,
  PATTERN_ANGLES,
  SHAPES,
  VIEW,
  isOpenShape,
  markerPath,
  seriesFill,
} from './chartStyle'
import type { Plot } from './chartStyle'

const axisNumber = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  maximumFractionDigits: 1,
})

function Swatch({
  props,
  index,
  patternId,
}: {
  props: ChartProps
  index: number
  patternId: string
}) {
  const shape = SHAPES[index]
  return (
    <svg width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
      {props.kind === 'bar' ? (
        <rect x="3" y="1" width="16" height="8" fill={seriesFill(patternId, index)} />
      ) : (
        <>
          <line
            x1="1"
            x2="21"
            y1="5"
            y2="5"
            stroke={COLORS[index]}
            strokeWidth="2"
            strokeDasharray={DASHES[index]}
          />
          <path
            d={markerPath(shape, 11, 5, 3)}
            fill={isOpenShape(shape) ? 'none' : COLORS[index]}
            stroke={COLORS[index]}
          />
        </>
      )}
    </svg>
  )
}

export default function ChartCard({ props }: { props: ChartProps }) {
  const [selected, setSelected] = useState<number | null>(null)
  const [showTable, setShowTable] = useState(false)
  const patternId = `chart${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const [min, max] = valueRange(props)
  const ticks = niceTicks(min, max)
  const low = ticks[0]
  const high = ticks[ticks.length - 1]
  const plot: Plot = {
    left: VIEW.left,
    right: VIEW.width - VIEW.right,
    top: VIEW.top,
    bottom: VIEW.height - VIEW.bottom,
    y: (value) =>
      VIEW.height -
      VIEW.bottom -
      ((value - low) / (high - low)) * (VIEW.height - VIEW.bottom - VIEW.top),
  }
  const count = props.x.values.length
  const xCenter = (i: number) =>
    props.kind === 'bar'
      ? plot.left + ((plot.right - plot.left) / count) * (i + 0.5)
      : plot.left + ((plot.right - plot.left) / Math.max(count - 1, 1)) * i
  const readout =
    selected === null
      ? null
      : `${props.x.values[selected]}: ${props.series
          .map((s) => `${s.label} ${formatValue(s.values[selected] ?? null, props.unit)}`)
          .join(' · ')}`
  return (
    <div
      data-testid="chart-card"
      className="w-full max-w-full rounded-2xl border border-gray-200 bg-white overflow-hidden"
    >
      <div aria-hidden="true" className="px-3 pt-2.5 text-sm font-semibold text-gray-900">
        {props.title}
      </div>
      <div className="px-1 pt-1">
        <svg
          role="img"
          aria-label={props.title}
          width="100%"
          viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
          className="block h-auto max-w-full"
        >
          <defs>
            {PATTERN_ANGLES.map((angle, i) =>
              i === 0 ? null : (
                <pattern
                  key={i}
                  id={`${patternId}-${i}`}
                  patternUnits="userSpaceOnUse"
                  width="6"
                  height="6"
                  patternTransform={`rotate(${angle})`}
                >
                  <rect width="6" height="6" fill={COLORS[i]} />
                  <rect width="2" height="6" fill="#ffffff" opacity="0.55" />
                </pattern>
              )
            )}
          </defs>
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={plot.left}
                x2={plot.right}
                y1={plot.y(tick)}
                y2={plot.y(tick)}
                stroke="#e5e7eb"
              />
              <text
                x={plot.left - 4}
                y={plot.y(tick)}
                textAnchor="end"
                dominantBaseline="middle"
                fontSize="9"
                fill="#4b5563"
              >
                {axisNumber.format(tick)}
              </text>
            </g>
          ))}
          {labelIndexes(count).map((i) => (
            <text
              key={i}
              x={xCenter(i)}
              y={VIEW.height - VIEW.bottom + 12}
              textAnchor="middle"
              fontSize="9"
              fill="#4b5563"
            >
              {String(props.x.values[i]).slice(0, 12)}
            </text>
          ))}
          {props.kind === 'bar' ? (
            <BarChart props={props} plot={plot} patternId={patternId} onSelect={setSelected} />
          ) : (
            <LineChart props={props} plot={plot} onSelect={setSelected} />
          )}
          {selected !== null && (
            <line
              x1={xCenter(selected)}
              x2={xCenter(selected)}
              y1={plot.top}
              y2={plot.bottom}
              stroke="#6b7280"
              strokeDasharray="2 2"
              pointerEvents="none"
            />
          )}
        </svg>
      </div>
      <ul
        aria-label="Legend"
        className="flex flex-wrap gap-x-3 gap-y-1 px-3 pt-1 text-xs text-gray-700"
      >
        {props.series.map((series, i) => (
          <li key={i} className="flex items-center gap-1.5">
            <Swatch props={props} index={i} patternId={patternId} />
            {series.label}
          </li>
        ))}
      </ul>
      <div
        data-testid="chart-readout"
        aria-live="polite"
        className="min-h-[1.25rem] px-3 pt-1 text-xs text-gray-600"
      >
        {readout ?? (props.yLabel ? `${props.yLabel}${props.unit ? ` (${props.unit})` : ''}` : '')}
      </div>
      <button
        type="button"
        aria-expanded={showTable}
        onClick={() => setShowTable((v) => !v)}
        className="w-full px-3 py-2 text-xs font-medium text-blue-600 hover:bg-gray-50 text-left"
      >
        {showTable ? 'Hide table' : 'Show table'}
      </button>
      {showTable && (
        <div className="px-2 pb-2">
          <TableCard props={chartAsTable(props)} />
        </div>
      )}
    </div>
  )
}
