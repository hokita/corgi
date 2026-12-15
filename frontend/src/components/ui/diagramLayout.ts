import type { DiagramProps } from '../../ui/catalog'

export interface Point {
  x: number
  y: number
}

export interface LaidOutNode {
  id: string
  x: number
  y: number
  width: number
  height: number
  lines: string[]
}

export interface LaidOutEdge {
  from: string
  to: string
  label: string | null
  points: Point[]
  labelAt: Point | null
}

export interface DiagramLayout {
  width: number
  height: number
  nodes: LaidOutNode[]
  edges: LaidOutEdge[]
}

const MAX_LINE_CHARS = 22
const CHAR_WIDTH = 7
const LINE_HEIGHT = 16
const PADDING_X = 12
const PADDING_Y = 8
const DECISION_EXTRA = 24
const MIN_NODE_WIDTH = 60
const DOT_SIZE = 18
const LABEL_CHAR_WIDTH = 6
const LABEL_HEIGHT = 16
const LOOP_REACH = 14
const LOOP_HALF_HEIGHT = 6
const LOOP_LABEL_GAP = 4

export function labelWidth(label: string): number {
  return label.length * LABEL_CHAR_WIDTH + 8
}

function shorten(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

export function wrapLabel(label: string, maxChars: number): string[] {
  const lines: string[] = []
  for (const word of label.trim().split(/\s+/)) {
    const last = lines[lines.length - 1]
    if (last !== undefined && `${last} ${word}`.length <= maxChars) {
      lines[lines.length - 1] = `${last} ${word}`
    } else {
      lines.push(word)
    }
  }
  const fitted = lines.map((line) => shorten(line, maxChars))
  if (fitted.length <= 2) return fitted
  return [fitted[0], `${fitted[1].slice(0, maxChars - 1)}…`]
}

function isDot(props: DiagramProps, shape: DiagramProps['nodes'][number]['shape']): boolean {
  return props.kind === 'state' && (shape === 'start' || shape === 'end')
}

function nodeSize(props: DiagramProps, node: DiagramProps['nodes'][number]) {
  if (isDot(props, node.shape)) return { width: DOT_SIZE, height: DOT_SIZE, lines: [] }
  const lines = wrapLabel(node.label, MAX_LINE_CHARS)
  const longest = Math.max(...lines.map((line) => line.length))
  const extra = node.shape === 'decision' ? DECISION_EXTRA : 0
  return {
    width: Math.max(MIN_NODE_WIDTH, longest * CHAR_WIDTH + PADDING_X * 2 + extra),
    height: lines.length * LINE_HEIGHT + PADDING_Y * 2,
    lines,
  }
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

function within(box: Box, p: Point): boolean {
  return Math.abs(p.x - box.x) <= box.width / 2 && Math.abs(p.y - box.y) <= box.height / 2
}

function boundaryToward(box: Box, p: Point): Point {
  const dx = p.x - box.x
  const dy = p.y - box.y
  const halfWidth = box.width / 2
  const halfHeight = box.height / 2
  if (dx === 0 && dy === 0) return { x: box.x, y: box.y + halfHeight }
  if (Math.abs(dy) * halfWidth > Math.abs(dx) * halfHeight) {
    const sy = dy < 0 ? -halfHeight : halfHeight
    return { x: box.x + (sy * dx) / dy, y: box.y + sy }
  }
  const sx = dx < 0 ? -halfWidth : halfWidth
  return { x: box.x + sx, y: box.y + (sx * dy) / dx }
}

function clipToNodes(points: Point[], from: Box, fromRoom: Box, to: Box, toRoom: Box): Point[] {
  const middle = points.filter((p) => !within(fromRoom, p) && !within(toRoom, p))
  const first = boundaryToward(from, middle[0] ?? to)
  const last = boundaryToward(to, middle[middle.length - 1] ?? from)
  return [first, ...middle, last]
}

export async function layoutDiagram(props: DiagramProps): Promise<DiagramLayout> {
  const { default: dagre } = await import('@dagrejs/dagre')
  const graph = new dagre.graphlib.Graph({ multigraph: true })
  graph.setGraph({
    rankdir: props.direction === 'right' ? 'LR' : 'TB',
    nodesep: 24,
    ranksep: 36,
    edgesep: 12,
    marginx: 8,
    marginy: 8,
  })
  graph.setDefaultEdgeLabel(() => ({}))
  const sizes = new Map(props.nodes.map((node) => [node.id, nodeSize(props, node)]))
  const loops = new Map<string, { index: number; label: string | null }[]>()
  props.edges.forEach((edge, index) => {
    if (edge.from !== edge.to) return
    loops.set(edge.from, [...(loops.get(edge.from) ?? []), { index, label: edge.label }])
  })
  const loopRoom = (id: string): number => {
    const own = loops.get(id)
    if (!own) return 0
    const widest = Math.max(0, ...own.map((loop) => (loop.label ? labelWidth(loop.label) : 0)))
    return LOOP_REACH + (widest ? LOOP_LABEL_GAP + widest : 0)
  }
  const loopLabels = (id: string): number[] =>
    (loops.get(id) ?? []).filter((loop) => loop.label).map((loop) => loop.index)
  for (const node of props.nodes) {
    const { width, height } = sizes.get(node.id)!
    graph.setNode(node.id, {
      width: width + loopRoom(node.id),
      height: Math.max(height, loopLabels(node.id).length * LABEL_HEIGHT),
    })
  }
  props.edges.forEach((edge, index) => {
    if (edge.from === edge.to) return
    const label = edge.label ?? ''
    graph.setEdge(
      edge.from,
      edge.to,
      {
        width: label ? labelWidth(label) : 0,
        height: label ? LABEL_HEIGHT : 0,
        labelpos: 'c',
      },
      `e${index}`
    )
  })
  dagre.layout(graph)
  const size = graph.graph()
  const rooms = new Map<string, Box>()
  const nodes = props.nodes.map((node) => {
    const placed = graph.node(node.id)
    const { width, height, lines } = sizes.get(node.id)!
    const y = placed.y ?? 0
    rooms.set(node.id, { x: placed.x ?? 0, y, width: placed.width, height: placed.height })
    const x = (placed.x ?? 0) - loopRoom(node.id) / 2
    return { id: node.id, x, y, width, height, lines }
  })
  const byId = new Map(nodes.map((node) => [node.id, node]))
  return {
    width: size.width ?? 0,
    height: size.height ?? 0,
    nodes,
    edges: props.edges.map((edge, index) => {
      if (edge.from === edge.to) {
        const node = byId.get(edge.from)!
        const right = node.x + node.width / 2
        const stacked = loopLabels(edge.from)
        const slot = stacked.indexOf(index) - (stacked.length - 1) / 2
        const top = node.y - LOOP_HALF_HEIGHT
        const bottom = node.y + LOOP_HALF_HEIGHT
        return {
          from: edge.from,
          to: edge.to,
          label: edge.label,
          points: [
            { x: right, y: top },
            { x: right + LOOP_REACH, y: top },
            { x: right + LOOP_REACH, y: bottom },
            { x: right, y: bottom },
          ],
          labelAt: edge.label
            ? {
                x: right + LOOP_REACH + LOOP_LABEL_GAP + labelWidth(edge.label) / 2,
                y: node.y + slot * LABEL_HEIGHT,
              }
            : null,
        }
      }
      const placed = graph.edge({ v: edge.from, w: edge.to, name: `e${index}` })
      return {
        from: edge.from,
        to: edge.to,
        label: edge.label,
        points: clipToNodes(
          placed.points ?? [],
          byId.get(edge.from)!,
          rooms.get(edge.from)!,
          byId.get(edge.to)!,
          rooms.get(edge.to)!
        ),
        labelAt:
          edge.label && placed.x !== undefined && placed.y !== undefined
            ? { x: placed.x, y: placed.y }
            : null,
      }
    }),
  }
}
