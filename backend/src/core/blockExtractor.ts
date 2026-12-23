import { MAX_FALLBACK_SOURCE_CHARS } from './blockRenderer'

export const MAX_BLOCK_BYTES = 96 * 1024

const BACKTICKS = '```'

export type BlockFailure = 'too_large' | 'unclosed'

export type BlockEvent =
  | { type: 'text'; text: string }
  | { type: 'block.open' }
  | { type: 'block'; source: string }
  | { type: 'block.failed'; reason: BlockFailure; source: string }

function fenceLine(line: string): string {
  return line.replace(/\r$/, '').trimEnd()
}

function couldBeFence(fence: string, tail: string): boolean {
  const line = tail.replace(/\r$/, '')
  if (fence.startsWith(line)) return true
  return line.startsWith(fence) && /^[ \t]*$/.test(line.slice(fence.length))
}

export class BlockExtractor {
  private readonly open: string
  private pending = ''
  private atLineStart = true
  private inBlock = false
  private lines: string[] = []
  private bytes = 0
  private oversize = false
  private skippingLine = false
  private prefix = ''

  constructor(
    fence: string,
    private readonly maxBytes = MAX_BLOCK_BYTES
  ) {
    this.open = BACKTICKS + fence
  }

  push(delta: string): BlockEvent[] {
    this.pending += delta
    const events: BlockEvent[] = []
    while (this.inBlock ? this.readBlock(events) : this.readText(events));
    return events
  }

  end(): BlockEvent[] {
    const events: BlockEvent[] = []
    if (this.inBlock) {
      if (!this.skippingLine && fenceLine(this.pending) === BACKTICKS) {
        this.closeBlock(events)
      } else {
        if (this.skippingLine) this.appendPrefix(this.pending.replace(/\r$/, ''))
        else if (this.pending) this.addLine(this.pending)
        events.push({
          type: 'block.failed',
          reason: this.oversize ? 'too_large' : 'unclosed',
          source: this.source(),
        })
        this.inBlock = false
      }
    } else if (this.pending) {
      events.push({ type: 'text', text: this.pending })
    }
    this.pending = ''
    return events
  }

  private readText(events: BlockEvent[]): boolean {
    let lineStart = 0
    if (!this.atLineStart) {
      const firstBreak = this.pending.indexOf('\n')
      lineStart = firstBreak === -1 ? this.pending.length : firstBreak + 1
    }
    for (;;) {
      const lineEnd = this.pending.indexOf('\n', lineStart)
      if (lineEnd === -1) break
      if (fenceLine(this.pending.slice(lineStart, lineEnd)) === this.open) {
        this.emitText(events, this.pending.slice(0, lineStart))
        this.pending = this.pending.slice(lineEnd + 1)
        this.startBlock(events)
        return true
      }
      lineStart = lineEnd + 1
    }
    const tail = this.pending.slice(lineStart)
    const held = couldBeFence(this.open, tail) ? tail : ''
    const released = this.pending.slice(0, this.pending.length - held.length)
    this.emitText(events, released)
    if (held) this.atLineStart = true
    else if (released) this.atLineStart = released.endsWith('\n')
    this.pending = held
    return false
  }

  private readBlock(events: BlockEvent[]): boolean {
    for (;;) {
      const lineEnd = this.pending.indexOf('\n')
      if (lineEnd === -1) {
        if (this.skippingLine) {
          this.appendPrefix(this.takeLineSoFar())
          return false
        }
        const pendingBytes = Buffer.byteLength(this.pending)
        const mayClose =
          !this.skippingLine &&
          pendingBytes <= this.maxBytes &&
          couldBeFence(BACKTICKS, this.pending)
        if (!mayClose && this.bytes + pendingBytes > this.maxBytes) {
          this.overflow(this.takeLineSoFar())
          this.skippingLine = true
        }
        return false
      }
      const line = this.pending.slice(0, lineEnd)
      this.pending = this.pending.slice(lineEnd + 1)
      if (this.skippingLine) {
        this.appendPrefix(line.replace(/\r$/, ''))
        this.skippingLine = false
        continue
      }
      if (fenceLine(line) === BACKTICKS) {
        this.closeBlock(events)
        return true
      }
      this.addLine(line)
    }
  }

  private startBlock(events: BlockEvent[]): void {
    this.inBlock = true
    this.lines = []
    this.bytes = 0
    this.oversize = false
    this.skippingLine = false
    this.prefix = ''
    events.push({ type: 'block.open' })
  }

  private addLine(line: string): void {
    if (this.oversize) return
    const clean = line.replace(/\r$/, '')
    const bytes = Buffer.byteLength(clean) + (this.lines.length > 0 ? 1 : 0)
    if (this.bytes + bytes > this.maxBytes) {
      this.overflow(clean)
      return
    }
    this.bytes += bytes
    this.lines.push(clean)
  }

  private takeLineSoFar(): string {
    const keepCarriageReturn = this.pending.endsWith('\r')
    const taken = keepCarriageReturn ? this.pending.slice(0, -1) : this.pending
    this.pending = keepCarriageReturn ? '\r' : ''
    return taken
  }

  private overflow(lineSoFar: string): void {
    this.oversize = true
    this.appendPrefix(this.lines.join('\n') + (this.lines.length > 0 ? '\n' : '') + lineSoFar)
    this.lines = []
  }

  private appendPrefix(text: string): void {
    if (this.prefix.length < MAX_FALLBACK_SOURCE_CHARS) {
      this.prefix = (this.prefix + text).slice(0, MAX_FALLBACK_SOURCE_CHARS)
    }
  }

  private source(): string {
    return this.oversize ? this.prefix : this.lines.join('\n')
  }

  private closeBlock(events: BlockEvent[]): void {
    const source = this.source()
    events.push(
      this.oversize
        ? { type: 'block.failed', reason: 'too_large', source }
        : { type: 'block', source }
    )
    this.inBlock = false
    this.atLineStart = true
  }

  private emitText(events: BlockEvent[], text: string): void {
    if (text) events.push({ type: 'text', text })
  }
}

const UI_FENCE_TAG = /^```((?:openui|a2ui)[\w-]*)$/
const JSON_FENCE = '```json'
const A2UI_TAG = '<a2ui>'
const SURFACE_KEY = '"createSurface"'

export class NearMissDetector {
  private line = ''
  private inJson = false
  private jsonHasSurface = false

  constructor(private readonly fence: string) {}

  push(text: string): number {
    this.line += text
    let found = 0
    let lineEnd = this.line.indexOf('\n')
    while (lineEnd !== -1) {
      found += this.readLine(fenceLine(this.line.slice(0, lineEnd)))
      this.line = this.line.slice(lineEnd + 1)
      lineEnd = this.line.indexOf('\n')
    }
    return found
  }

  end(): number {
    const found = this.line ? this.readLine(fenceLine(this.line)) : 0
    this.line = ''
    const unclosed = this.inJson && this.jsonHasSurface ? 1 : 0
    this.inJson = false
    return found + unclosed
  }

  private readLine(line: string): number {
    if (this.inJson) {
      if (line === BACKTICKS) {
        this.inJson = false
        return this.jsonHasSurface ? 1 : 0
      }
      if (line.includes(SURFACE_KEY)) this.jsonHasSurface = true
      return 0
    }
    if (line === JSON_FENCE) {
      this.inJson = true
      this.jsonHasSurface = false
      return 0
    }
    if (line === A2UI_TAG) return 1
    const tag = UI_FENCE_TAG.exec(line)?.[1]
    return tag !== undefined && tag !== this.fence ? 1 : 0
  }
}
