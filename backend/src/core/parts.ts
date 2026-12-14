export interface TextPart {
  id: string
  index: number
  type: 'text'
  text: string
}

export type Part = TextPart

export type MessageStatus = 'complete' | 'interrupted' | 'error'

export type EndReason =
  | 'max_tokens'
  | 'step_limit'
  | 'deadline'
  | 'cancelled'
  | 'content_filter'
  | 'error'

export type PartEvent =
  | { type: 'part.start'; index: number; part: Part }
  | { type: 'part.delta'; index: number; delta: { text: string } }
  | { type: 'part.end'; index: number; part: Part }

export class PartAssembler {
  private readonly assembled: Part[] = []
  private open: TextPart | undefined

  text(delta: string): PartEvent[] {
    if (!delta) return []
    const events: PartEvent[] = []
    if (!this.open) {
      const index = this.assembled.length
      this.open = { id: `p${index}`, index, type: 'text', text: '' }
      this.assembled.push(this.open)
      events.push({ type: 'part.start', index, part: { ...this.open } })
    }
    this.open.text += delta
    events.push({ type: 'part.delta', index: this.open.index, delta: { text: delta } })
    return events
  }

  close(): PartEvent[] {
    if (!this.open) return []
    const part = { ...this.open }
    this.open = undefined
    return [{ type: 'part.end', index: part.index, part }]
  }

  get parts(): Part[] {
    return this.assembled.map((p) => ({ ...p }))
  }

  get content(): string {
    return this.assembled.map((p) => p.text).join('')
  }
}
