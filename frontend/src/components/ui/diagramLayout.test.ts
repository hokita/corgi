import { describe, it, expect } from 'vitest'
import { layoutDiagram, textWidth, wrapLabel } from './diagramLayout'
import type { DiagramProps } from '@shared-ui/catalog'

const flow: DiagramProps = {
  kind: 'flowchart',
  title: 'Deploy',
  direction: null,
  nodes: [
    { id: 'build', label: 'Build the bundle', shape: 'start', tone: null },
    { id: 'ok', label: 'Tests pass?', shape: 'decision', tone: null },
    { id: 'fix', label: 'Fix the failing test first', shape: 'step', tone: 'warn' },
    { id: 'ship', label: 'Ship', shape: 'end', tone: 'good' },
  ],
  edges: [
    { from: 'build', to: 'ok', label: null },
    { from: 'ok', to: 'ship', label: 'yes' },
    { from: 'ok', to: 'fix', label: 'no' },
    { from: 'fix', to: 'build', label: 'again' },
    { from: 'ship', to: 'ship', label: 'hotfix' },
  ],
  caption: null,
}

function finite(n: number) {
  return Number.isFinite(n)
}

describe('textWidth', () => {
  it('counts Latin characters at about 7 px and full-width characters at 1 em at 12 px', () => {
    expect(textWidth('abc', 12)).toBeCloseTo(21)
    expect(textWidth('日本語', 12)).toBe(36)
    expect(textWidth('かなカナ한글', 12)).toBe(72)
    expect(textWidth('ＡＢ（）', 12)).toBe(48)
    expect(textWidth('API呼び出し', 12)).toBeCloseTo(21 + 48)
  })

  it('scales with the font size', () => {
    expect(textWidth('日本', 11)).toBe(22)
  })
})

describe('wrapLabel', () => {
  it('keeps a short label on one line', () => {
    expect(wrapLabel('Validate props', 154)).toEqual(['Validate props'])
  })

  it('wraps at spaces into at most two lines and ends an overflow with …', () => {
    expect(wrapLabel('Search or data tool ran this turn?', 154)).toEqual([
      'Search or data tool',
      'ran this turn?',
    ])
    expect(wrapLabel('one two three four five six seven eight nine ten', 84)).toEqual([
      'one two',
      'three four…',
    ])
  })

  it('cuts a single word that is wider than a line', () => {
    expect(wrapLabel('Supercalifragilisticexpialidocious', 70)).toEqual(['Supercali…'])
  })

  it('wraps a 20-character Japanese label by width, between characters', () => {
    const label = '日本語のラベルが長すぎる場合は二行に折り返す'
    const lines = wrapLabel(label, 154)
    expect(lines).toHaveLength(2)
    expect(lines.join('').replace('…', '')).toBe(
      label.slice(0, lines.join('').replace('…', '').length)
    )
    for (const line of lines) expect(textWidth(line, 12)).toBeLessThanOrEqual(154)
  })

  it('wraps mixed Japanese and English without splitting English words', () => {
    const lines = wrapLabel('Gemini APIの呼び出しが失敗したらリトライする', 154)
    for (const line of lines) expect(textWidth(line, 12)).toBeLessThanOrEqual(154)
    expect(lines[0].startsWith('Gemini API')).toBe(true)
    expect(lines.join('')).not.toMatch(/Gem$|^ini/)
  })
})

describe('layoutDiagram', () => {
  it('places every node and routes every edge, including a cycle and a self-loop', async () => {
    const layout = await layoutDiagram(flow)
    expect(layout.nodes.map((n) => n.id)).toEqual(['build', 'ok', 'fix', 'ship'])
    expect(layout.edges).toHaveLength(5)
    for (const node of layout.nodes) {
      expect([node.x, node.y, node.width, node.height].every(finite)).toBe(true)
      expect(node.x - node.width / 2).toBeGreaterThanOrEqual(0)
      expect(node.x + node.width / 2).toBeLessThanOrEqual(layout.width)
    }
    for (const edge of layout.edges) {
      expect(edge.points.length).toBeGreaterThanOrEqual(2)
      expect(edge.points.every((p) => finite(p.x) && finite(p.y))).toBe(true)
    }
    expect(layout.edges.find((e) => e.label === 'yes')?.labelAt).not.toBeNull()
    expect(layout.edges.find((e) => e.label === null)?.labelAt).toBeNull()
  })

  it('draws a self-loop as a small loop on the right of its node, with room for the label', async () => {
    const layout = await layoutDiagram(flow)
    const ship = layout.nodes.find((n) => n.id === 'ship')!
    const right = ship.x + ship.width / 2
    const loop = layout.edges.find((e) => e.from === 'ship' && e.to === 'ship')!
    expect(loop.points[0]).toEqual({ x: right, y: ship.y - 6 })
    expect(loop.points[loop.points.length - 1]).toEqual({ x: right, y: ship.y + 6 })
    for (const p of loop.points) {
      expect(p.x).toBeGreaterThanOrEqual(right)
      expect(Math.abs(p.y - ship.y)).toBeLessThanOrEqual(ship.height / 2)
    }
    const labelWidth = loop.labelSize!.width
    expect(loop.labelAt!.x - labelWidth / 2).toBeGreaterThan(
      Math.max(...loop.points.map((p) => p.x))
    )
    expect(loop.labelAt!.x + labelWidth / 2).toBeLessThanOrEqual(layout.width)
    for (const other of layout.nodes.filter((n) => n.id !== 'ship')) {
      const overlapsX = Math.abs(other.x - loop.labelAt!.x) < other.width / 2 + labelWidth / 2
      const overlapsY = Math.abs(other.y - loop.labelAt!.y) < other.height / 2 + 8
      expect(overlapsX && overlapsY).toBe(false)
    }
  })

  it('starts and ends every other edge on the drawn boundary of a node that has a self-loop', async () => {
    const node = (id: string, label: string) => ({ id, label, shape: null, tone: null })
    const chain: DiagramProps = {
      ...flow,
      direction: 'right',
      nodes: [node('a', 'Queued'), node('b', 'Running'), node('c', 'Finished')],
      edges: [
        { from: 'a', to: 'b', label: 'start' },
        { from: 'b', to: 'b', label: 'heartbeat every minute' },
        { from: 'b', to: 'c', label: 'done' },
        { from: 'c', to: 'b', label: 'retry' },
      ],
    }
    for (const props of [chain, { ...chain, direction: null }]) {
      const layout = await layoutDiagram(props)
      const box = new Map(layout.nodes.map((n) => [n.id, n]))
      const onBoundary = (p: { x: number; y: number }, id: string) => {
        const n = box.get(id)!
        const dx = Math.abs(p.x - n.x)
        const dy = Math.abs(p.y - n.y)
        const near = (a: number, b: number) => Math.abs(a - b) < 0.5
        return (
          (near(dx, n.width / 2) && dy <= n.height / 2 + 0.5) ||
          (near(dy, n.height / 2) && dx <= n.width / 2 + 0.5)
        )
      }
      for (const edge of layout.edges.filter((e) => e.from !== e.to)) {
        expect(onBoundary(edge.points[0], edge.from)).toBe(true)
        expect(onBoundary(edge.points[edge.points.length - 1], edge.to)).toBe(true)
      }
    }
  })

  it('keeps a stack of self-loop labels on a bottom node inside the canvas', async () => {
    const node = (id: string, label: string) => ({ id, label, shape: null, tone: null })
    const loops = ['tick', 'retry', 'pause', 'resume'].map((label) => ({
      from: 'b',
      to: 'b',
      label,
    }))
    const layout = await layoutDiagram({
      ...flow,
      nodes: [node('a', 'Queued'), node('b', 'Running')],
      edges: [{ from: 'a', to: 'b', label: null }, ...loops],
    })
    const a = layout.nodes.find((n) => n.id === 'a')!
    const labels = layout.edges.filter((e) => e.from === 'b' && e.to === 'b')
    expect(labels).toHaveLength(4)
    const ys = labels.map((e) => e.labelAt!.y)
    expect(new Set(ys).size).toBe(4)
    for (const y of ys) {
      expect(y - 8).toBeGreaterThanOrEqual(0)
      expect(y + 8).toBeLessThanOrEqual(layout.height)
      expect(y - 8).toBeGreaterThanOrEqual(a.y + a.height / 2)
    }
  })

  it('fits Japanese node and edge labels inside their node, their label box and the canvas', async () => {
    const node = (id: string, label: string) => ({ id, label, shape: null, tone: null })
    const layout = await layoutDiagram({
      ...flow,
      nodes: [
        node('a', '日本語のラベルが長すぎる場合は二行に折り返す'),
        node('b', 'Gemini APIの呼び出しが失敗したらリトライする'),
      ],
      edges: [{ from: 'a', to: 'b', label: 'メッセージを受信したら再接続する' }],
    })
    for (const n of layout.nodes) {
      for (const line of n.lines) expect(textWidth(line, 12) + 24).toBeLessThanOrEqual(n.width)
      expect(n.x - n.width / 2).toBeGreaterThanOrEqual(0)
      expect(n.x + n.width / 2).toBeLessThanOrEqual(layout.width)
    }
    const edge = layout.edges[0]
    expect(edge.labelLines.length).toBeGreaterThanOrEqual(1)
    const box = edge.labelSize!
    for (const line of edge.labelLines)
      expect(textWidth(line, 11) + 8).toBeLessThanOrEqual(box.width)
    expect(box.height).toBe(edge.labelLines.length * 14 + 2)
    expect(edge.labelAt!.x - box.width / 2).toBeGreaterThanOrEqual(0)
    expect(edge.labelAt!.x + box.width / 2).toBeLessThanOrEqual(layout.width)
  })

  it('lays out top to bottom by default and left to right for direction right', async () => {
    const chain: DiagramProps = {
      ...flow,
      nodes: flow.nodes.slice(0, 2),
      edges: [{ from: 'build', to: 'ok', label: null }],
    }
    const down = await layoutDiagram(chain)
    expect(down.nodes[1].y).toBeGreaterThan(down.nodes[0].y)
    const right = await layoutDiagram({ ...chain, direction: 'right' })
    expect(right.nodes[1].x).toBeGreaterThan(right.nodes[0].x)
  })

  it('sizes nodes from their wrapped label and keeps state start and end as small dots', async () => {
    const layout = await layoutDiagram(flow)
    const ship = layout.nodes.find((n) => n.id === 'ship')!
    const fix = layout.nodes.find((n) => n.id === 'fix')!
    expect(fix.lines).toEqual(['Fix the failing test', 'first'])
    expect(fix.width).toBeGreaterThan(ship.width)
    expect(fix.height).toBeGreaterThan(ship.height)
    const states = await layoutDiagram({
      ...flow,
      kind: 'state',
      nodes: flow.nodes.map((n) => ({ ...n, shape: n.shape === 'decision' ? 'state' : n.shape })),
    })
    const start = states.nodes.find((n) => n.id === 'build')!
    expect(start).toMatchObject({ width: 18, height: 18, lines: [] })
  })
})
