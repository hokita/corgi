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
  labelLines: string[]
  labelSize: { width: number; height: number } | null
  points: Point[]
  labelAt: Point | null
}

export interface DiagramLayout {
  width: number
  height: number
  nodes: LaidOutNode[]
  edges: LaidOutEdge[]
}

export const NODE_FONT_SIZE = 12
export const EDGE_FONT_SIZE = 11
const NODE_LINE_WIDTH = 154
const EDGE_LINE_WIDTH = 120
const HALF_WIDTH_EM = 7 / 12
const LINE_HEIGHT = 16
export const LABEL_LINE_HEIGHT = 14
const LABEL_PADDING_X = 8
const LABEL_PADDING_Y = 2
const PADDING_X = 12
const PADDING_Y = 8
const DECISION_EXTRA = 24
const MIN_NODE_WIDTH = 60
const DOT_SIZE = 18
const LOOP_REACH = 14
const LOOP_HALF_HEIGHT = 6
const LOOP_LABEL_GAP = 4
const FULL_WIDTH = /[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꥠ-꥿가-힣豈-﫿︰-﹏＀-｠￠-￦\u{20000}-\u{3FFFD}]/u

function isFullWidth(char: string): boolean {
  return FULL_WIDTH.test(char)
}

export function textWidth(text: string, fontSize: number): number {
  let width = 0
  for (const char of text) width += isFullWidth(char) ? fontSize : fontSize * HALF_WIDTH_EM
  return width
}

interface Token {
  text: string
  spaced: boolean
}

function tokens(label: string): Token[] {
  const result: Token[] = []
  let word = ''
  let spaced = false
  const flush = () => {
    if (word) result.push({ text: word, spaced })
    word = ''
    spaced = false
  }
  for (const char of label.trim()) {
    if (/\s/.test(char)) {
      flush()
      spaced = true
    } else if (isFullWidth(char)) {
      const before = spaced
      flush()
      result.push({ text: char, spaced: before })
    } else {
      word += char
    }
  }
  flush()
  return result
}

function withEllipsis(text: string, maxWidth: number, fontSize: number): string {
  let kept = [...text]
  while (kept.length > 0 && textWidth(`${kept.join('')}…`, fontSize) > maxWidth)
    kept = kept.slice(0, -1)
  return `${kept.join('')}…`
}

export function wrapLabel(
  label: string,
  maxWidth: number,
  fontSize = NODE_FONT_SIZE,
  maxLines = 2
): string[] {
  const lines: string[] = []
  for (const token of tokens(label)) {
    const last = lines[lines.length - 1]
    const joined =
      last === undefined ? token.text : `${last}${token.spaced ? ' ' : ''}${token.text}`
    if (last !== undefined && textWidth(joined, fontSize) <= maxWidth) {
      lines[lines.length - 1] = joined
    } else {
      lines.push(token.text)
    }
  }
  const fitted = lines.map((line) =>
    textWidth(line, fontSize) <= maxWidth ? line : withEllipsis(line, maxWidth, fontSize)
  )
  if (fitted.length <= maxLines) return fitted
  const kept = fitted.slice(0, maxLines)
  kept[maxLines - 1] = withEllipsis(kept[maxLines - 1], maxWidth, fontSize)
  return kept
}

function edgeLabel(label: string | null) {
  if (!label) return { lines: [], size: null }
  const lines = wrapLabel(label, EDGE_LINE_WIDTH, EDGE_FONT_SIZE)
  const widest = Math.max(...lines.map((line) => textWidth(line, EDGE_FONT_SIZE)))
  return {
    lines,
    size: {
      width: widest + LABEL_PADDING_X,
      height: lines.length * LABEL_LINE_HEIGHT + LABEL_PADDING_Y,
    },
  }
}

function isDot(props: DiagramProps, shape: DiagramProps['nodes'][number]['shape']): boolean {
  return props.kind === 'state' && (shape === 'start' || shape === 'end')
}

function nodeSize(props: DiagramProps, node: DiagramProps['nodes'][number]) {
  if (isDot(props, node.shape)) return { width: DOT_SIZE, height: DOT_SIZE, lines: [] }
  const lines = wrapLabel(node.label, NODE_LINE_WIDTH)
  const longest = Math.max(...lines.map((line) => textWidth(line, NODE_FONT_SIZE)))
  const extra = node.shape === 'decision' ? DECISION_EXTRA : 0
  return {
    width: Math.max(MIN_NODE_WIDTH, Math.ceil(longest) + PADDING_X * 2 + extra),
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
  const labels = props.edges.map((edge) => edgeLabel(edge.label))
  const loops = new Map<string, number[]>()
  props.edges.forEach((edge, index) => {
    if (edge.from !== edge.to) return
    loops.set(edge.from, [...(loops.get(edge.from) ?? []), index])
  })
  const loopLabels = (id: string): number[] =>
    (loops.get(id) ?? []).filter((index) => labels[index].size !== null)
  const stackHeight = (id: string): number =>
    loopLabels(id).reduce((sum, index) => sum + labels[index].size!.height, 0)
  const loopRoom = (id: string): number => {
    if (!loops.has(id)) return 0
    const widest = Math.max(0, ...loopLabels(id).map((index) => labels[index].size!.width))
    return LOOP_REACH + (widest ? LOOP_LABEL_GAP + widest : 0)
  }
  for (const node of props.nodes) {
    const { width, height } = sizes.get(node.id)!
    graph.setNode(node.id, {
      width: width + loopRoom(node.id),
      height: Math.max(height, stackHeight(node.id)),
    })
  }
  props.edges.forEach((edge, index) => {
    if (edge.from === edge.to) return
    const size = labels[index].size
    graph.setEdge(
      edge.from,
      edge.to,
      { width: size?.width ?? 0, height: size?.height ?? 0, labelpos: 'c' },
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
  const loopLabelAt = (id: string, index: number): Point => {
    const node = byId.get(id)!
    const stacked = loopLabels(id)
    const before = stacked
      .slice(0, stacked.indexOf(index))
      .reduce((sum, other) => sum + labels[other].size!.height, 0)
    const own = labels[index].size!
    return {
      x: node.x + node.width / 2 + LOOP_REACH + LOOP_LABEL_GAP + own.width / 2,
      y: node.y - stackHeight(id) / 2 + before + own.height / 2,
    }
  }
  return {
    width: size.width ?? 0,
    height: size.height ?? 0,
    nodes,
    edges: props.edges.map((edge, index) => {
      const { lines: labelLines, size: labelSize } = labels[index]
      const base = { from: edge.from, to: edge.to, label: edge.label, labelLines, labelSize }
      if (edge.from === edge.to) {
        const node = byId.get(edge.from)!
        const right = node.x + node.width / 2
        const top = node.y - LOOP_HALF_HEIGHT
        const bottom = node.y + LOOP_HALF_HEIGHT
        return {
          ...base,
          points: [
            { x: right, y: top },
            { x: right + LOOP_REACH, y: top },
            { x: right + LOOP_REACH, y: bottom },
            { x: right, y: bottom },
          ],
          labelAt: labelSize ? loopLabelAt(edge.from, index) : null,
        }
      }
      const placed = graph.edge({ v: edge.from, w: edge.to, name: `e${index}` })
      return {
        ...base,
        points: clipToNodes(
          placed.points ?? [],
          byId.get(edge.from)!,
          rooms.get(edge.from)!,
          byId.get(edge.to)!,
          rooms.get(edge.to)!
        ),
        labelAt:
          labelSize && placed.x !== undefined && placed.y !== undefined
            ? { x: placed.x, y: placed.y }
            : null,
      }
    }),
  }
}
