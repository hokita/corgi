import type { ActivityEnd, ActivityStart } from '../providers/AIProvider'
import { NOTICE_TEXT } from './notices'
import type { NoticeKind } from './notices'

export interface TextPart {
  id: string
  index: number
  type: 'text'
  text: string
}

export interface ActivityPart {
  id: string
  index: number
  type: 'activity'
  tool: string
  label: string
  status: 'running' | 'done' | 'error'
  durationMs?: number
}

export interface NoticePart {
  id: string
  index: number
  type: 'notice'
  kind: NoticeKind
  text: string
}

export type Part = TextPart | ActivityPart | NoticePart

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
  private openText: TextPart | undefined
  private readonly runningActivities = new Map<string, ActivityPart>()

  text(delta: string): PartEvent[] {
    if (!delta) return []
    const events: PartEvent[] = []
    if (!this.openText) {
      this.openText = { ...this.slot(), type: 'text', text: '' }
      this.assembled.push(this.openText)
      events.push({ type: 'part.start', index: this.openText.index, part: { ...this.openText } })
    }
    this.openText.text += delta
    events.push({ type: 'part.delta', index: this.openText.index, delta: { text: delta } })
    return events
  }

  activity(item: ActivityStart | ActivityEnd): PartEvent[] {
    if (item.phase === 'start') {
      const events = this.closeText()
      const part: ActivityPart = {
        ...this.slot(),
        type: 'activity',
        tool: item.tool,
        label: item.label,
        status: 'running',
      }
      this.assembled.push(part)
      this.runningActivities.set(item.id, part)
      events.push({ type: 'part.start', index: part.index, part: { ...part } })
      return events
    }
    const part = this.runningActivities.get(item.id)
    if (!part) return []
    this.runningActivities.delete(item.id)
    part.label = item.label
    part.status = item.status
    part.durationMs = item.durationMs
    return [{ type: 'part.end', index: part.index, part: { ...part } }]
  }

  notice(kind: NoticeKind): PartEvent[] {
    const events = this.closeText()
    const part: NoticePart = { ...this.slot(), type: 'notice', kind, text: NOTICE_TEXT[kind] }
    this.assembled.push(part)
    events.push({ type: 'part.start', index: part.index, part: { ...part } })
    events.push({ type: 'part.end', index: part.index, part: { ...part } })
    return events
  }

  close(unfinishedActivity: 'done' | 'error' = 'done'): PartEvent[] {
    const events = this.closeText()
    for (const part of this.runningActivities.values()) {
      part.status = unfinishedActivity
      events.push({ type: 'part.end', index: part.index, part: { ...part } })
    }
    this.runningActivities.clear()
    return events
  }

  get parts(): Part[] {
    return this.assembled.map((p) => ({ ...p }))
  }

  get content(): string {
    return this.assembled.map((p) => (p.type === 'text' ? p.text : '')).join('')
  }

  private closeText(): PartEvent[] {
    if (!this.openText) return []
    const part = { ...this.openText }
    this.openText = undefined
    return [{ type: 'part.end', index: part.index, part }]
  }

  private slot(): { id: string; index: number } {
    const index = this.assembled.length
    return { id: `p${index}`, index }
  }
}
