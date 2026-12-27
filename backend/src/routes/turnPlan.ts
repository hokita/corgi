import type { FirestoreMessage } from '../services/firestore'

const DOCUMENT_ID = /^[A-Za-z0-9_-]{1,64}$/

export function parseClientMessageId(
  value: unknown
): { ok: true; id: string | undefined } | { ok: false } {
  if (value === undefined) return { ok: true, id: undefined }
  return typeof value === 'string' && DOCUMENT_ID.test(value)
    ? { ok: true, id: value }
    : { ok: false }
}

export function isStoredTurn(
  history: FirestoreMessage[],
  clientMessageId: string | undefined
): boolean {
  return (
    clientMessageId !== undefined &&
    history.some((m) => m.role === 'user' && m.id === clientMessageId)
  )
}
