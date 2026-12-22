import type { OutputMode } from '../ui/outputMode'
import type { Usage } from './model'
import type { BlockFailure, BlockResult } from './blockRenderer'

export class TurnMetrics {
  private readonly startedAt: number
  private steps = 0
  private inputTokens = 0
  private outputTokens = 0
  private reasoningTokens = 0
  private firstTextMs: number | null = null
  private firstUiMs: number | null = null
  private toolRenderCalls = 0
  private toolInvalidCalls = 0
  private blocks = 0
  private rendered = 0
  private readonly failureCodes: BlockFailure[] = []

  constructor(
    private readonly mode: OutputMode,
    private readonly now: () => number = Date.now
  ) {
    this.startedAt = now()
  }

  step(usage?: Usage): void {
    this.steps++
    this.inputTokens += usage?.input ?? 0
    this.outputTokens += usage?.output ?? 0
    this.reasoningTokens += usage?.reasoning ?? 0
  }

  firstText(): void {
    this.firstTextMs ??= this.elapsed()
  }

  firstUi(): void {
    this.firstUiMs ??= this.elapsed()
  }

  toolRender(valid: boolean): void {
    this.toolRenderCalls++
    if (!valid) this.toolInvalidCalls++
  }

  block(result: BlockResult): void {
    this.blocks++
    this.rendered += result.rendered
    if (result.failure) this.failureCodes.push(result.failure)
  }

  line(): string {
    return JSON.stringify({
      event: 'genui.turn',
      mode: this.mode,
      steps: this.steps,
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      reasoningTokens: this.reasoningTokens,
      firstTextMs: this.firstTextMs,
      firstUiMs: this.firstUiMs,
      totalMs: this.elapsed(),
      toolRenderCalls: this.toolRenderCalls,
      toolInvalidCalls: this.toolInvalidCalls,
      blocks: this.blocks,
      rendered: this.rendered,
      fallbacks: this.failureCodes.length,
      failureCodes: this.failureCodes,
    })
  }

  private elapsed(): number {
    return this.now() - this.startedAt
  }
}
