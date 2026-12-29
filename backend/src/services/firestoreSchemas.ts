import { z } from 'zod'
import type { MessageStatus } from '../core/parts'
import { OUTPUT_MODES } from '../ui/outputMode'
import type { OutputMode } from '../ui/outputMode'
import { firestoreTimestamp } from './firestoreTimestamp'

const MESSAGE_STATUSES: readonly string[] = ['complete', 'interrupted', 'error']

function isOutputMode(value: unknown): value is OutputMode {
  return OUTPUT_MODES.some((mode) => mode === value)
}

function isMessageStatus(value: unknown): value is MessageStatus {
  return typeof value === 'string' && MESSAGE_STATUSES.includes(value)
}

const optionalOutputMode = z
  .unknown()
  .optional()
  .transform((value) => (isOutputMode(value) ? value : undefined))

export const conversationDocument = z.object({
  uid: z.string(),
  title: z.string().catch(''),
  lastMessage: z.string().catch(''),
  createdAt: firestoreTimestamp,
  updatedAt: firestoreTimestamp,
  outputMode: optionalOutputMode,
})

export const messageDocument = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  createdAt: firestoreTimestamp,
  suggestions: z.array(z.string()).optional().catch(undefined),
  schemaVersion: z.unknown().optional(),
  parts: z.unknown().optional(),
  status: z
    .unknown()
    .optional()
    .transform((value) => (isMessageStatus(value) ? value : undefined)),
  replyId: z.string().optional().catch(undefined),
  outputMode: optionalOutputMode,
})

export const englishMistakeDocument = z.object({
  uid: z.string(),
  conversationId: z.string(),
  originalText: z.string(),
  correctedText: z.string(),
  category: z.string(),
  severity: z.string(),
  patternKey: z.string(),
  type: z.enum(['mistake', 'suggestion']),
  createdAt: firestoreTimestamp,
})
