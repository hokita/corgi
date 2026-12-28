import { useId, useRef, useState } from 'react'
import { chartAsTable } from '@shared-ui/catalog'
import type { ChartProps } from '@shared-ui/catalog'
import BarChart from './BarChart'
import LineChart from './LineChart'
import TableCard from './TableCard'
import {
  chronological,
  formatValue,
  niceTicks,
  tickLabels,
  valueRange,
  xLabelPlan,
  xPositions,
} from './chartScale'
import {
  COLORS,
  DASHES,
  PATTERN_ANGLES,
  FALLBACK_WIDTH,
  SHAPES,
  TICK_FONT_PX,
  chartFrame,
  isOpenShape,
  markerPath,
  seriesFill,
} from './chartStyle'
import type { Plot } from './chartStyle'
import { useElementWidth } from './useElementWidth'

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

const WORD_CHAR = /[\p{L}\p{N}]/u

function namesUnit(label: string, unit: string): boolean {
  const escaped = unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const before = WORD_CHAR.test(unit[0]) ? '(?<![\\p{L}\\p{N}])' : ''
  const after = WORD_CHAR.test(unit[unit.length - 1]) ? '(?![\\p{L}\\p{N}])' : ''
  return new RegExp(`${before}${escaped}${after}`, 'iu').test(label)
}

function valueTitle(yLabel: string | null, unit: string | null): string {
  if (!yLabel) return ''
  if (!unit || namesUnit(yLabel, unit)) return yLabel
  return `${yLabel} (${unit})`
}

export default function ChartCard({ props }: { props: ChartProps }) {
  const data = chronological(props)
  const [selected, setSelected] = useState<number[] | null>(null)
  const [showTable, setShowTable] = useState(false)
  const patternId = `chart${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const drawingRef = useRef<HTMLDivElement>(null)
  const width = useElementWidth(drawingRef, FALLBACK_WIDTH)
  const [min, max] = valueRange(data)
  const ticks = niceTicks(min, max)
  const { labels, caption } = tickLabels(ticks)
  const low = ticks[0]
  const high = ticks[ticks.length - 1]
  const frame = chartFrame(width, labels)
  const plot: Plot = {
    left: frame.left,
    right: frame.right,
    top: frame.top,
    bottom: frame.bottom,
    y: (value) => frame.bottom - ((value - low) / (high - low)) * (frame.bottom - frame.top),
  }
  const xs = xPositions(data, plot.left, plot.right)
  const xCenter = (i: number) => xs[i]
  const readout =
    selected === null
      ? null
      : selected
          .map(
            (i) =>
              `${data.x.values[i]}: ${data.series
                .map((s) => `${s.label} ${formatValue(s.values[i] ?? null, data.unit)}`)
                .join(' · ')}`
          )
          .join('; ')
  return (
    <div
      data-testid="chart-card"
      className="w-full max-w-full rounded-container border border-gray-200 bg-white overflow-hidden"
    >
      <div aria-hidden="true" className="px-3 pt-2.5 text-sm font-semibold text-gray-900">
        {data.title}
      </div>
      <div ref={drawingRef} className="px-1 pt-1">
        <svg
          role="img"
          aria-label={data.title}
          width={frame.width}
          height={frame.height}
          viewBox={`0 0 ${frame.width} ${frame.height}`}
          className="block"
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
          {ticks.map((tick, n) => (
            <g key={tick}>
              <line
                x1={plot.left}
                x2={plot.right}
                y1={plot.y(tick)}
                y2={plot.y(tick)}
                stroke="#e5e7eb"
              />
              <text
                data-testid="chart-y-label"
                x={plot.left - 4}
                y={plot.y(tick)}
                textAnchor="end"
                dominantBaseline="middle"
                fontSize={TICK_FONT_PX}
                fill="#4b5563"
              >
                {labels[n]}
              </text>
            </g>
          ))}
          {xLabelPlan(data.x.values, xs, frame.width).map((label) => (
            <text
              key={label.index}
              data-testid="chart-x-label"
              x={label.x}
              y={frame.bottom + 18}
              textAnchor="middle"
              fontSize={TICK_FONT_PX}
              fill="#4b5563"
            >
              {label.text}
            </text>
          ))}
          {data.kind === 'bar' ? (
            <BarChart props={data} plot={plot} patternId={patternId} onSelect={setSelected} />
          ) : (
            <LineChart props={data} plot={plot} xs={xs} onSelect={setSelected} />
          )}
          {selected !== null && (
            <line
              x1={xCenter(selected[0])}
              x2={xCenter(selected[0])}
              y1={plot.top}
              y2={plot.bottom}
              stroke="#6b7280"
              strokeDasharray="2 2"
              pointerEvents="none"
            />
          )}
        </svg>
      </div>
      {caption && (
        <div data-testid="chart-axis-caption" className="px-3 text-xs text-gray-500">
          {caption}
        </div>
      )}
      <ul
        aria-label="Legend"
        className="flex flex-wrap gap-x-3 gap-y-1 px-3 pt-1 text-xs text-gray-700"
      >
        {data.series.map((series, i) => (
          <li key={i} className="flex items-center gap-1.5">
            <Swatch props={data} index={i} patternId={patternId} />
            {series.label}
          </li>
        ))}
      </ul>
      <div
        data-testid="chart-readout"
        aria-live="polite"
        className="min-h-[1.25rem] px-3 pt-1 text-xs text-gray-600"
      >
        {readout ?? valueTitle(data.yLabel, data.unit)}
      </div>
      <button
        type="button"
        aria-expanded={showTable}
        onClick={() => setShowTable((v) => !v)}
        className="w-full px-3 py-2 text-xs font-medium text-accent hover:bg-gray-50 text-left"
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
