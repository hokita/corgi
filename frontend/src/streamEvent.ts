import { z } from 'zod'
import type { MessageEnd, Part } from './types'

const partBase = { id: z.string(), index: z.number() }

const citation = z.looseObject({
  title: z.string(),
  url: z.string(),
  domain: z.string().optional(),
})

const partSchema = z.discriminatedUnion('type', [
  z.looseObject({ ...partBase, type: z.literal('text'), text: z.string() }),
  z.looseObject({
    ...partBase,
    type: z.literal('activity'),
    tool: z.string(),
    label: z.string(),
    status: z.enum(['running', 'done', 'error']),
    durationMs: z.number().optional(),
  }),
  z.looseObject({
    ...partBase,
    type: z.literal('notice'),
    kind: z.enum(['truncated', 'repetition', 'step_limit', 'deadline', 'ui_fallback']),
    text: z.string(),
    source: z.string().optional(),
    fallbackText: z.string().optional(),
  }),
  z.looseObject({
    ...partBase,
    type: z.literal('reasoning'),
    summary: z.string(),
    durationMs: z.number().optional(),
  }),
  z.looseObject({
    ...partBase,
    type: z.literal('sources'),
    queries: z.array(z.string()).optional(),
    sources: z.array(citation),
    attribution: z.looseObject({ provider: z.string(), html: z.string() }).optional(),
  }),
  z.looseObject({
    ...partBase,
    type: z.literal('ui'),
    component: z.string(),
    version: z.number(),
    props: z.unknown(),
    fallbackText: z.string(),
  }),
]) satisfies z.ZodType<Part>

const messageEnd = {
  status: z.enum(['complete', 'interrupted', 'error']),
  reason: z
    .enum(['max_tokens', 'step_limit', 'deadline', 'cancelled', 'content_filter', 'error'])
    .optional(),
} satisfies Record<keyof MessageEnd, z.ZodType>

const streamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('chunk'), text: z.string() }),
  z.object({ type: z.literal('meta'), conversationId: z.string(), title: z.string() }),
  z.object({ type: z.literal('suggestions'), items: z.array(z.string()) }),
  z.object({ type: z.literal('progress'), message: z.string() }),
  z.object({ type: z.literal('done') }),
  z.object({ type: z.literal('error'), message: z.string() }),
  z.object({ type: z.literal('message.start'), messageId: z.string() }),
  z.object({ type: z.literal('part.start'), index: z.number(), part: partSchema }),
  z.object({
    type: z.literal('part.delta'),
    index: z.number(),
    delta: z.object({ text: z.string() }),
  }),
  z.object({ type: z.literal('part.end'), index: z.number(), part: partSchema }),
  z.object({ type: z.literal('message.end'), ...messageEnd }),
])

export type StreamEvent = z.infer<typeof streamEventSchema>

export function parseStreamEvent(raw: string): StreamEvent | undefined {
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return undefined
  }
  const parsed = streamEventSchema.safeParse(json)
  return parsed.success ? parsed.data : undefined
}
