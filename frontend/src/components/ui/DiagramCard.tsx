import { useEffect, useId, useState } from 'react'
import { diagramMermaid, diagramOutline } from '../../ui/catalog'
import type { DiagramProps } from '../../ui/catalog'
import MarkdownMessage from '../MarkdownMessage'
import { EDGE_FONT_SIZE, LABEL_LINE_HEIGHT, NODE_FONT_SIZE, layoutDiagram } from './diagramLayout'
import type { DiagramLayout, LaidOutNode, Point } from './diagramLayout'

type Node = DiagramProps['nodes'][number]
type Tone = NonNullable<Node['tone']>

const TONES: Record<Tone, { fill: string; stroke: string }> = {
  neutral: { fill: '#f3f4f6', stroke: '#6b7280' },
  good: { fill: '#ecfdf5', stroke: '#059669' },
  warn: { fill: '#fffbeb', stroke: '#d97706' },
  bad: { fill: '#fef2f2', stroke: '#dc2626' },
}
const STEP = { fill: '#eff6ff', stroke: '#2563eb' }
const MIN_SCALE = 0.75
const LINE_HEIGHT = 16
const COPIED_MS = 2000

function colors(node: Node) {
  if (node.tone) return TONES[node.tone]
  if (node.shape === 'decision') return TONES.warn
  if (node.shape === 'start' || node.shape === 'end') return TONES.neutral
  return STEP
}

function NodeShape({
  kind,
  node,
  box,
}: {
  kind: DiagramProps['kind']
  node: Node
  box: LaidOutNode
}) {
  const { fill, stroke } = colors(node)
  const left = box.x - box.width / 2
  const top = box.y - box.height / 2
  if (kind === 'state' && node.shape === 'start') {
    return <circle cx={box.x} cy={box.y} r={7} fill="#111827" />
  }
  if (kind === 'state' && node.shape === 'end') {
    return (
      <>
        <circle cx={box.x} cy={box.y} r={9} fill="#ffffff" stroke="#111827" strokeWidth={1.5} />
        <circle cx={box.x} cy={box.y} r={5} fill="#111827" />
      </>
    )
  }
  if (node.shape === 'decision') {
    const tip = 12
    const right = left + box.width
    const bottom = top + box.height
    const points = [
      [left + tip, top],
      [right - tip, top],
      [right, box.y],
      [right - tip, bottom],
      [left + tip, bottom],
      [left, box.y],
    ]
    return (
      <polygon
        points={points.map(([x, y]) => `${x},${y}`).join(' ')}
        fill={fill}
        stroke={stroke}
        strokeWidth={1.2}
      />
    )
  }
  const pill = kind === 'flowchart' && (node.shape === 'start' || node.shape === 'end')
  const radius = pill ? box.height / 2 : kind === 'state' ? 14 : 8
  return (
    <rect
      x={left}
      y={top}
      width={box.width}
      height={box.height}
      rx={radius}
      fill={fill}
      stroke={stroke}
      strokeWidth={1.2}
    />
  )
}

function pathOf(points: Point[]): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ')
}

function Drawing({
  props,
  layout,
  markerId,
}: {
  props: DiagramProps
  layout: DiagramLayout
  markerId: string
}) {
  const name = `${props.kind === 'state' ? 'State diagram' : 'Flowchart'}: ${props.title}`
  const byId = new Map(props.nodes.map((node) => [node.id, node]))
  return (
    <svg
      role="img"
      aria-label={name}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      className="block h-auto"
      style={{
        width: '100%',
        maxWidth: layout.width,
        minWidth: layout.width * MIN_SCALE,
      }}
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
          <path d="M0 0L10 5L0 10z" fill="#6b7280" />
        </marker>
      </defs>
      {layout.edges.map((edge, i) => (
        <path
          key={`edge-${i}`}
          d={pathOf(edge.points)}
          fill="none"
          stroke="#6b7280"
          strokeWidth={1.3}
          markerEnd={`url(#${markerId})`}
        />
      ))}
      {layout.edges.map((edge, i) => {
        if (!edge.labelAt || !edge.labelSize) return null
        const { x, y } = edge.labelAt
        const { width, height } = edge.labelSize
        const firstLine = y - ((edge.labelLines.length - 1) * LABEL_LINE_HEIGHT) / 2 + 4
        return (
          <g key={`label-${i}`}>
            <rect
              x={x - width / 2}
              y={y - height / 2}
              width={width}
              height={height}
              rx={4}
              fill="#ffffff"
            />
            <text x={x} y={firstLine} textAnchor="middle" fontSize={EDGE_FONT_SIZE} fill="#374151">
              {edge.labelLines.map((line, j) => (
                <tspan key={j} x={x} dy={j === 0 ? 0 : LABEL_LINE_HEIGHT}>
                  {line}
                </tspan>
              ))}
            </text>
          </g>
        )
      })}
      {layout.nodes.map((box) => {
        const node = byId.get(box.id)!
        const firstLine = box.y - ((box.lines.length - 1) * LINE_HEIGHT) / 2 + 4
        return (
          <g key={box.id} data-node={box.id}>
            <NodeShape kind={props.kind} node={node} box={box} />
            {box.lines.length > 0 && (
              <text
                x={box.x}
                y={firstLine}
                textAnchor="middle"
                fontSize={NODE_FONT_SIZE}
                fill="#111827"
              >
                {box.lines.map((line, i) => (
                  <tspan key={i} x={box.x} dy={i === 0 ? 0 : LINE_HEIGHT}>
                    {line}
                  </tspan>
                ))}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

export default function DiagramCard({ props }: { props: DiagramProps }) {
  const [layout, setLayout] = useState<DiagramLayout | null>(null)
  const [showList, setShowList] = useState(false)
  const [copied, setCopied] = useState(false)
  const markerId = `diagram${useId().replace(/[^a-zA-Z0-9]/g, '')}`

  useEffect(() => {
    let current = true
    layoutDiagram(props).then((result) => {
      if (current) setLayout(result)
    })
    return () => {
      current = false
    }
  }, [props])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])

  async function copy() {
    await navigator.clipboard.writeText(diagramMermaid(props))
    setCopied(true)
  }

  const list = showList || !layout
  return (
    <div
      data-testid="diagram-card"
      className="w-full max-w-full rounded-2xl border border-gray-200 bg-white overflow-hidden"
    >
      <div aria-hidden="true" className="px-3 pt-2.5 text-sm font-semibold text-gray-900">
        {props.title}
      </div>
      {layout && (
        <div className="overflow-x-auto px-2 pt-2">
          <Drawing props={props} layout={layout} markerId={markerId} />
        </div>
      )}
      {list && (
        <div data-testid="diagram-list" className="px-3 pt-2 text-sm">
          <MarkdownMessage content={diagramOutline(props)} />
        </div>
      )}
      {props.caption && <div className="px-3 pt-1 text-xs text-gray-500">{props.caption}</div>}
      <div className="flex gap-4 px-3 py-2 text-xs font-medium text-blue-600">
        <button
          type="button"
          aria-expanded={showList}
          disabled={!layout}
          onClick={() => setShowList((v) => !v)}
          className="hover:underline disabled:text-gray-400"
        >
          {showList ? 'Hide list' : 'Show as list'}
        </button>
        <button type="button" onClick={copy} className="hover:underline">
          {copied ? 'Copied!' : 'Copy as Mermaid'}
        </button>
      </div>
    </div>
  )
}
