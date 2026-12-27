import type { OutputMode } from '../ui/outputMode'
import type { Usage } from './model'
import type { DecodeIssue } from '../ui/formats/types'
import { failureDetails } from './blockRenderer'
import type { BlockFailure, BlockResult } from './blockRenderer'

export type BlockTally = Pick<
  BlockResult,
  'rendered' | 'failures' | 'overflow' | 'details' | 'componentFailures'
>

export class TurnMetrics {
  private readonly startedAt: number
  private steps = 0
  private stepOpen = false
  private unpricedSteps = 0
  private inputTokens = 0
  private outputTokens = 0
  private reasoningTokens = 0
  private firstTextMs: number | null = null
  private firstUiMs: number | null = null
  private toolRenderCalls = 0
  private toolInvalidCalls = 0
  private blocks = 0
  private rendered = 0
  private fallbacks = 0
  private overflowed = 0
  private nearMissFences = 0
  private readonly failureCodes: BlockFailure[] = []
  private readonly failureDetails: DecodeIssue[] = []
  private readonly componentFailures: DecodeIssue[] = []
  readonly decodeErrors: string[] = []

  constructor(
    private readonly requestedMode: OutputMode,
    private readonly effectiveMode: OutputMode,
    private readonly now: () => number = Date.now
  ) {
    this.startedAt = now()
  }

  stepStarted(): void {
    if (this.stepOpen) this.unpricedSteps++
    this.stepOpen = true
  }

  step(usage?: Usage): void {
    this.stepOpen = false
    if (!usage) this.unpricedSteps++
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

  block(result: BlockTally): void {
    this.blocks++
    this.rendered += result.rendered
    this.overflowed += result.overflow
    if (result.failures.length > 0) this.fallbacks++
    this.failureCodes.push(...result.failures)
    this.failureDetails.push(...failureDetails(result))
    this.componentFailures.push(...result.componentFailures)
  }

  decoded(errors: string[] | undefined): void {
    this.decodeErrors.push(...(errors ?? []))
  }

  overflow(): void {
    this.overflowed++
  }

  nearMiss(count: number): void {
    this.nearMissFences += count
  }

  failureLines(): string[] {
    const line = (code: string, { component, rule, path }: DecodeIssue) =>
      JSON.stringify({
        event: 'genui.block_failure',
        mode: this.effectiveMode,
        code,
        component,
        rule,
        path,
      })
    return [
      ...this.failureCodes.map((code, i) => line(code, this.failureDetails[i])),
      ...this.componentFailures.map((issue) => line('component_invalid', issue)),
    ]
  }

  line(): string {
    return JSON.stringify({
      event: 'genui.turn',
      mode: this.effectiveMode,
      requestedMode: this.requestedMode,
      effectiveMode: this.effectiveMode,
      steps: this.steps,
      unpricedSteps: this.unpricedSteps + (this.stepOpen ? 1 : 0),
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
      fallbacks: this.fallbacks,
      failureCodes: this.failureCodes,
      partialFailures: this.componentFailures.length,
      overflow: this.overflowed,
      nearMissFences: this.nearMissFences,
    })
  }

  private elapsed(): number {
    return this.now() - this.startedAt
  }
}
