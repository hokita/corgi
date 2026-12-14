import type { Usage } from '../core/model'
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'
import { LangfuseSpanProcessor } from '@langfuse/otel'

let provider: NodeTracerProvider | undefined
let spanProcessor: LangfuseSpanProcessor | undefined

export function initLangfuse(): void {
  if (!process.env.LANGFUSE_PUBLIC_KEY || !process.env.LANGFUSE_SECRET_KEY) return
  spanProcessor = new LangfuseSpanProcessor()
  provider = new NodeTracerProvider({ spanProcessors: [spanProcessor] })
  provider.register()
}

export async function flushLangfuse(): Promise<void> {
  await spanProcessor?.forceFlush()
}

export async function shutdownLangfuse(): Promise<void> {
  await provider?.shutdown()
}

export function toUsageDetails(usage?: Usage): Record<string, number> | undefined {
  if (!usage) return undefined
  const details: Record<string, number> = {}
  if (usage.input !== undefined) details.input = usage.input
  if (usage.output !== undefined) details.output = usage.output
  if (usage.reasoning !== undefined) details.reasoning = usage.reasoning
  if (usage.total !== undefined) details.total = usage.total
  return Object.keys(details).length > 0 ? details : undefined
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function toTraceValue(value: unknown): string {
  return JSON.stringify(value)
}
