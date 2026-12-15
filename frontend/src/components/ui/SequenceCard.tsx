import { useId } from 'react'
import { sequenceMermaid, sequenceOutline } from '../../ui/catalog'
import type { SequenceProps } from '../../ui/catalog'
import DiagramFrame, { MIN_SCALE } from './DiagramFrame'
import { EDGE_FONT_SIZE, LABEL_LINE_HEIGHT, NODE_FONT_SIZE } from './diagramLayout'
import type { Point } from './diagramLayout'
import {
  SELF_LOOP_HEIGHT,
  SELF_LOOP_WIDTH,
  SEQUENCE_MARGIN,
  layoutSequence,
} from './sequenceLayout'

const HEADER_LINE_HEIGHT = 16

function Lines({
  lines,
  at,
  anchor,
  fontSize,
  lineHeight,
  fill,
}: {
  lines: string[]
  at: Point
  anchor: 'middle' | 'start'
  fontSize: number
  lineHeight: number
  fill: string
}) {
  const first = at.y - ((lines.length - 1) * lineHeight) / 2 + 4
  return (
    <text x={at.x} y={first} textAnchor={anchor} fontSize={fontSize} fill={fill}>
      {lines.map((line, i) => (
        <tspan key={i} x={at.x} dy={i === 0 ? 0 : lineHeight}>
          {line}
        </tspan>
      ))}
    </text>
  )
}

export default function SequenceCard({ props }: { props: SequenceProps }) {
  const layout = layoutSequence(props)
  const markerId = `sequence${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const marker = `url(#${markerId})`
  return (
    <DiagramFrame
      testId="sequence-card"
      title={props.title}
      caption={props.caption}
      outline={sequenceOutline(props)}
      mermaid={sequenceMermaid(props)}
    >
      <svg
        role="img"
        aria-label={`Sequence diagram: ${props.title}`}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="block h-auto"
        style={{ width: '100%', maxWidth: layout.width, minWidth: layout.width * MIN_SCALE }}
      >
        <defs>
          <marker
            id={markerId}
            viewBox="0 0 10 10"
            refX={9}
            refY={5}
            markerWidth={7}
            markerHeight={7}
            orient="auto-start-reverse"
          >
            <path d="M0 0L10 5L0 10z" fill="#374151" />
          </marker>
        </defs>
        {layout.columns.map((column) => (
          <line
            key={`life-${column.id}`}
            x1={column.x}
            x2={column.x}
            y1={layout.lifelineTop}
            y2={layout.lifelineBottom}
            stroke="#d1d5db"
            strokeDasharray="4 4"
          />
        ))}
        {layout.columns.map((column) => (
          <g key={column.id} data-participant={column.id}>
            <rect
              x={column.x - column.header.width / 2}
              y={SEQUENCE_MARGIN}
              width={column.header.width}
              height={column.header.height}
              rx={6}
              fill="#f3f4f6"
              stroke="#9ca3af"
            />
            <Lines
              lines={column.header.lines}
              at={{ x: column.x, y: SEQUENCE_MARGIN + column.header.height / 2 }}
              anchor="middle"
              fontSize={NODE_FONT_SIZE}
              lineHeight={HEADER_LINE_HEIGHT}
              fill="#111827"
            />
          </g>
        ))}
        {layout.rows.map((row, i) => (
          <g key={i} data-message={row.kind}>
            {row.kind === 'note' && row.box && (
              <rect
                x={row.box.x}
                y={row.box.y}
                width={row.box.width}
                height={row.box.height}
                rx={4}
                fill="#fefce8"
                stroke="#ca8a04"
              />
            )}
            {row.kind === 'arrow' && (
              <path
                d={`M${row.fromX},${row.y} L${row.toX},${row.y}`}
                stroke="#374151"
                strokeWidth={1.3}
                fill="none"
                strokeDasharray={row.dashed ? '5 3' : undefined}
                markerEnd={marker}
              />
            )}
            {row.kind === 'self' && (
              <path
                d={`M${row.fromX},${row.y} L${row.fromX + SELF_LOOP_WIDTH},${row.y} L${row.fromX + SELF_LOOP_WIDTH},${row.y + SELF_LOOP_HEIGHT} L${row.fromX},${row.y + SELF_LOOP_HEIGHT}`}
                stroke="#374151"
                strokeWidth={1.3}
                fill="none"
                strokeDasharray={row.dashed ? '5 3' : undefined}
                markerEnd={marker}
              />
            )}
            <Lines
              lines={row.lines}
              at={row.labelAt}
              anchor={row.kind === 'self' ? 'start' : 'middle'}
              fontSize={EDGE_FONT_SIZE}
              lineHeight={LABEL_LINE_HEIGHT}
              fill="#111827"
            />
          </g>
        ))}
      </svg>
    </DiagramFrame>
  )
}
