import { describe, it, expect } from 'vitest'
import { layoutSequence } from './sequenceLayout'
import { textWidth } from './diagramLayout'
import type { SequenceProps } from '@shared-ui/catalog'

const stream: SequenceProps = {
  title: 'Streaming',
  participants: [
    { id: 'browser', label: 'Browser' },
    { id: 'backend', label: 'Backend' },
    { id: 'gemini', label: 'Gemini' },
  ],
  messages: [
    { from: 'browser', to: 'backend', label: 'POST message', style: 'call' },
    { from: 'backend', to: 'gemini', label: 'streamStep', style: null },
    { from: 'gemini', to: 'backend', label: 'text / tool calls', style: 'reply' },
    { from: 'backend', to: 'backend', label: 'validate', style: 'call' },
    { from: 'browser', to: 'gemini', label: 'Stop aborts both', style: 'note' },
  ],
  caption: null,
}

describe('layoutSequence', () => {
  it('places one column per participant, left to right in order and evenly spaced', () => {
    const layout = layoutSequence(stream)
    const xs = layout.columns.map((c) => c.x)
    expect(layout.columns.map((c) => c.id)).toEqual(['browser', 'backend', 'gemini'])
    expect(xs[1] - xs[0]).toBeCloseTo(xs[2] - xs[1])
    expect(xs[0] - layout.columns[0].header.width / 2).toBeGreaterThanOrEqual(0)
  })

  it('stacks the messages top to bottom below the headers, in order', () => {
    const layout = layoutSequence(stream)
    const headerBottom = Math.max(...layout.columns.map((c) => c.header.height))
    const ys = layout.rows.map((r) => r.y)
    expect(ys[0]).toBeGreaterThan(headerBottom)
    for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThan(ys[i - 1])
    expect(layout.lifelineBottom).toBeGreaterThan(ys[ys.length - 1])
    expect(layout.height).toBeGreaterThan(layout.lifelineBottom)
  })

  it('marks arrows, self messages and notes, with arrow ends on the lifelines', () => {
    const layout = layoutSequence(stream)
    const x = new Map(layout.columns.map((c) => [c.id, c.x]))
    expect(layout.rows.map((r) => r.kind)).toEqual(['arrow', 'arrow', 'arrow', 'self', 'note'])
    expect(layout.rows[0]).toMatchObject({ fromX: x.get('browser'), toX: x.get('backend') })
    expect(layout.rows[2]).toMatchObject({ dashed: true })
    expect(layout.rows[0]).toMatchObject({ dashed: false })
    const note = layout.rows[4]
    expect(note.box!.x).toBeLessThan(x.get('browser')!)
    expect(note.box!.x + note.box!.width).toBeGreaterThan(x.get('gemini')!)
  })

  it('keeps every label and header inside the canvas, including Japanese ones', () => {
    const japanese: SequenceProps = {
      ...stream,
      participants: [
        { id: 'browser', label: 'ブラウザ' },
        { id: 'backend', label: 'バックエンドサーバー' },
        { id: 'gemini', label: 'Gemini' },
      ],
      messages: [
        {
          from: 'browser',
          to: 'backend',
          label: 'メッセージを送信してストリームを開始する',
          style: 'call',
        },
        { from: 'gemini', to: 'gemini', label: '思考の要約を生成する', style: null },
      ],
    }
    const layout = layoutSequence(japanese)
    for (const column of layout.columns) {
      for (const line of column.header.lines) {
        expect(textWidth(line, 11)).toBeLessThanOrEqual(column.header.width - 12)
      }
      expect(column.x + column.header.width / 2).toBeLessThanOrEqual(layout.width)
    }
    for (const row of layout.rows) {
      const widest = Math.max(...row.lines.map((line) => textWidth(line, 11)))
      expect(row.labelAt.x - (row.kind === 'self' ? 0 : widest / 2)).toBeGreaterThanOrEqual(0)
      expect(row.labelAt.x + (row.kind === 'self' ? widest : widest / 2)).toBeLessThanOrEqual(
        layout.width
      )
    }
    const arrow = layout.rows[0]
    const span = Math.abs(arrow.toX - arrow.fromX)
    for (const line of arrow.lines) expect(textWidth(line, 11)).toBeLessThanOrEqual(span)
  })

  it('fits four lanes into a 390 px phone card (about 312 px) without overlapping headers', () => {
    const four: SequenceProps = {
      ...stream,
      participants: [
        { id: 'browser', label: 'Browser' },
        { id: 'backend', label: 'Backend' },
        { id: 'gemini', label: 'Gemini' },
        { id: 'firestore', label: 'Firestore' },
      ],
      messages: [
        { from: 'browser', to: 'backend', label: 'POST message', style: 'call' },
        { from: 'backend', to: 'firestore', label: 'save user message', style: 'call' },
        { from: 'backend', to: 'backend', label: 'validate render call', style: 'call' },
        { from: 'backend', to: 'browser', label: 'part.delta (SSE)', style: 'reply' },
      ],
    }
    const layout = layoutSequence(four)
    expect(layout.width).toBeLessThanOrEqual(312)
    for (let i = 1; i < layout.columns.length; i++) {
      const left = layout.columns[i - 1]
      const right = layout.columns[i]
      expect(left.x + left.header.width / 2).toBeLessThanOrEqual(right.x - right.header.width / 2)
    }
    for (const column of layout.columns) expect(column.header.lines.join('')).not.toContain('…')
  })

  it('keeps a long Japanese message between neighbouring lanes whole, in up to three lines', () => {
    const label = 'メッセージを送信してストリームを開始'
    const layout = layoutSequence({
      ...stream,
      participants: [...stream.participants, { id: 'db', label: 'DB' }],
      messages: [{ from: 'browser', to: 'backend', label, style: 'call' }],
    })
    const row = layout.rows[0]
    expect(row.lines.length).toBeLessThanOrEqual(3)
    expect(row.lines.join('')).toBe(label)
    for (const line of row.lines) {
      expect(textWidth(line, 11)).toBeLessThanOrEqual(Math.abs(row.toX - row.fromX))
    }
  })

  it('never cuts a single long word between neighbouring lanes', () => {
    const layout = layoutSequence({
      ...stream,
      participants: [...stream.participants, { id: 'db', label: 'DB' }],
      messages: [{ from: 'backend', to: 'browser', label: 'message.end', style: 'reply' }],
    })
    const row = layout.rows[0]
    expect(row.lines).toEqual(['message.end'])
    const width = textWidth('message.end', 11)
    expect(row.labelAt.x - width / 2).toBeGreaterThanOrEqual(0)
    expect(row.labelAt.x + width / 2).toBeLessThanOrEqual(layout.width)
  })
})
