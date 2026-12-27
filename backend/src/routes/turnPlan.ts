import type { FirestoreMessage } from '../services/firestore'

export type TurnPlan =
  | { kind: 'store' }
  | { kind: 'rerun'; replyId: string; message: string; earlier: FirestoreMessage[] }
  | { kind: 'answered' }

const DOCUMENT_ID = /^[A-Za-z0-9_-]{1,64}$/

export function parseClientMessageId(
  value: unknown
): { ok: true; id: string | undefined } | { ok: false } {
  if (value === undefined) return { ok: true, id: undefined }
  return typeof value === 'string' && DOCUMENT_ID.test(value)
    ? { ok: true, id: value }
    : { ok: false }
}

export function planTurn(
  history: FirestoreMessage[],
  clientMessageId: string | undefined
): TurnPlan {
  const index = clientMessageId
    ? history.findIndex((m) => m.role === 'user' && m.id === clientMessageId)
    : -1
  if (index === -1) return { kind: 'store' }
  const turn = history[index]
  const later = history.slice(index + 1)
  const reply = later.find((m) => m.id === turn.replyId)
  const superseded = later.some((m) => m.role === 'user')
  if (!turn.replyId || superseded || reply?.status === 'complete') return { kind: 'answered' }
  return {
    kind: 'rerun',
    replyId: turn.replyId,
    message: turn.content,
    earlier: history.slice(0, index),
  }
}
