import type { SequenceProps } from '../../ui/catalog'
import { LABEL_LINE_HEIGHT, textWidth, wrapLabel } from './diagramLayout'
import type { Point } from './diagramLayout'

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface SequenceColumn {
  id: string
  x: number
  header: { width: number; height: number; lines: string[] }
}

export interface SequenceRow {
  kind: 'arrow' | 'self' | 'note'
  y: number
  fromX: number
  toX: number
  dashed: boolean
  lines: string[]
  labelAt: Point
  box: Box | null
}

export interface SequenceLayout {
  width: number
  height: number
  lifelineTop: number
  lifelineBottom: number
  columns: SequenceColumn[]
  rows: SequenceRow[]
}

export const SEQUENCE_MARGIN = 4
export const SEQUENCE_FONT_SIZE = 11
const WIDE_GAP = 110
const NARROW_GAP = 76
const NARROW_FROM = 4
const ARROW_MAX_LINES = 3
const MAX_LABEL_LANES = 2
const HEADER_PADDING_X = 6
const HEADER_GUTTER = 4
export const HEADER_LINE_HEIGHT = 14
const HEADER_PADDING_Y = 6
const MIN_HEADER_WIDTH = 40
const ROW_GAP = 12
const ARROW_LABEL_GAP = 6
const LABEL_INSET = 8
export const SELF_LOOP_WIDTH = 28
export const SELF_LOOP_HEIGHT = 18
const SELF_LABEL_GAP = 4
const SELF_LABEL_WIDTH = 120
const NOTE_OVERHANG = 24
const NOTE_PADDING_X = 8
const NOTE_PADDING_Y = 4
const MIN_NOTE_TEXT_WIDTH = 104

function widest(lines: string[], fontSize: number): number {
  return Math.max(0, ...lines.map((line) => textWidth(line, fontSize)))
}

function longestWord(label: string): number {
  const words = label.match(/[^\s\u1100-\uffff]+/g) ?? []
  return Math.max(0, ...words.map((word) => textWidth(word, SEQUENCE_FONT_SIZE)))
}

function header(label: string, gap: number) {
  const lines = wrapLabel(label, gap - HEADER_GUTTER - HEADER_PADDING_X * 2, SEQUENCE_FONT_SIZE)
  return {
    lines,
    width: Math.max(MIN_HEADER_WIDTH, widest(lines, SEQUENCE_FONT_SIZE) + HEADER_PADDING_X * 2),
    height: lines.length * HEADER_LINE_HEIGHT + HEADER_PADDING_Y * 2,
  }
}

export function layoutSequence(props: SequenceProps): SequenceLayout {
  const gap = props.participants.length >= NARROW_FROM ? NARROW_GAP : WIDE_GAP
  const headers = props.participants.map((p) => header(p.label, gap))
  const firstX = SEQUENCE_MARGIN + Math.max(headers[0].width / 2, NOTE_OVERHANG)
  const index = new Map(props.participants.map((p, i) => [p.id, i]))
  const columns: SequenceColumn[] = props.participants.map((p, i) => ({
    id: p.id,
    x: firstX + i * gap,
    header: headers[i],
  }))
  const xOf = (id: string) => columns[index.get(id) ?? 0].x
  const lifelineTop = SEQUENCE_MARGIN + Math.max(...headers.map((h) => h.height))
  let cursor = lifelineTop + ROW_GAP
  let right = Math.max(...columns.map((c) => c.x + c.header.width / 2))
  const rows: SequenceRow[] = props.messages.map((message) => {
    const fromX = xOf(message.from)
    const toX = xOf(message.to)
    const dashed = message.style === 'reply'
    if (message.style === 'note') {
      const left = Math.min(fromX, toX) - NOTE_OVERHANG
      const span = Math.abs(toX - fromX) + NOTE_OVERHANG * 2
      const lines = wrapLabel(
        message.label,
        Math.max(MIN_NOTE_TEXT_WIDTH, span - NOTE_PADDING_X * 2),
        SEQUENCE_FONT_SIZE
      )
      const width = Math.max(span, widest(lines, SEQUENCE_FONT_SIZE) + NOTE_PADDING_X * 2)
      const height = lines.length * LABEL_LINE_HEIGHT + NOTE_PADDING_Y * 2
      const x = Math.max(SEQUENCE_MARGIN, left - (width - span) / 2)
      const box = { x, y: cursor, width, height }
      right = Math.max(right, x + width)
      cursor += height + ROW_GAP
      return {
        kind: 'note',
        y: box.y + height / 2,
        fromX,
        toX,
        dashed: false,
        lines,
        labelAt: { x: x + width / 2, y: box.y + height / 2 },
        box,
      }
    }
    if (message.from === message.to) {
      const lines = wrapLabel(message.label, SELF_LABEL_WIDTH, SEQUENCE_FONT_SIZE)
      const labelHeight = lines.length * LABEL_LINE_HEIGHT
      const labelX = fromX + SELF_LOOP_WIDTH + SELF_LABEL_GAP
      const y = cursor
      const rowHeight = Math.max(SELF_LOOP_HEIGHT, labelHeight)
      right = Math.max(right, labelX + widest(lines, SEQUENCE_FONT_SIZE))
      cursor = y + rowHeight + ROW_GAP
      return {
        kind: 'self',
        y,
        fromX,
        toX,
        dashed,
        lines,
        labelAt: { x: labelX, y: y + rowHeight / 2 },
        box: null,
      }
    }
    const span = Math.abs(toX - fromX)
    const lineWidth = Math.min(
      Math.max(span - LABEL_INSET, longestWord(message.label)),
      gap * MAX_LABEL_LANES
    )
    const lines = wrapLabel(message.label, lineWidth, SEQUENCE_FONT_SIZE, ARROW_MAX_LINES)
    const labelHeight = lines.length * LABEL_LINE_HEIGHT
    const half = widest(lines, SEQUENCE_FONT_SIZE) / 2
    const x = Math.max(SEQUENCE_MARGIN + half, (fromX + toX) / 2)
    right = Math.max(right, x + half)
    const y = cursor + labelHeight + ARROW_LABEL_GAP
    cursor = y + ROW_GAP
    return {
      kind: 'arrow',
      y,
      fromX,
      toX,
      dashed,
      lines,
      labelAt: { x, y: cursor - ROW_GAP - ARROW_LABEL_GAP - labelHeight / 2 },
      box: null,
    }
  })
  const lifelineBottom = cursor
  return {
    width: right + SEQUENCE_MARGIN,
    height: lifelineBottom + SEQUENCE_MARGIN,
    lifelineTop,
    lifelineBottom,
    columns,
    rows,
  }
}
