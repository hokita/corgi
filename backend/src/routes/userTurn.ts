import type { Response } from 'express'
import type { Message } from '../providers/AIProvider'
import type { AlreadySentResponse, SendMessageRequest } from '../models/api'
import * as db from '../services/firestore'
import { historyText } from '../core/parts'
import { formatActionMessage, parseUiAction } from '../ui/shared/actions'
import { planTurn } from './turnPlan'

export interface PendingReplyWait {
  timeoutMs: number
  pollMs: number
}

export const DEFAULT_PENDING_REPLY_WAIT: PendingReplyWait = { timeoutMs: 10_000, pollMs: 250 }
const PENDING_REPLY_MAX_AGE_MS = 2 * 60_000

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function awaitsReply(last: db.FirestoreMessage | undefined): boolean {
  if (last?.role !== 'user' || !last.replyId) return false
  return Date.now() - Date.parse(last.createdAt) < PENDING_REPLY_MAX_AGE_MS
}

export async function settledHistory(
  conversationId: string,
  wait: PendingReplyWait
): Promise<db.FirestoreMessage[]> {
  const deadline = Date.now() + wait.timeoutMs
  for (;;) {
    const history = await db.getMessages(conversationId)
    if (!awaitsReply(history[history.length - 1]) || Date.now() >= deadline) return history
    await sleep(wait.pollMs)
  }
}

export function userTurnMessage(body: SendMessageRequest): { message: string } | { error: string } {
  if (body.action === undefined) {
    return body.message?.trim() ? { message: body.message } : { error: 'message is required' }
  }
  if (body.message !== undefined) return { error: 'send either message or action' }
  const parsed = parseUiAction(body.action)
  if (!parsed.ok) return { error: parsed.tooLarge ? 'action is too large' : 'invalid action' }
  return { message: formatActionMessage(parsed.action) }
}

async function addUserTurn(
  conversationId: string,
  message: string,
  v2: boolean,
  clientMessageId: string | undefined
): Promise<string | undefined> {
  if (!v2) {
    await db.addMessage(conversationId, 'user', message)
    return undefined
  }
  const replyId = db.newMessageId(conversationId)
  await db.addUserMessage(conversationId, message, replyId, clientMessageId)
  return replyId
}

function toModelHistory(history: db.FirestoreMessage[]): Message[] {
  return history
    .filter((m) => m.role === 'user' || m.content.trim() !== '')
    .map(({ role, content, parts }) => ({
      role,
      content: parts?.some((p) => p.type === 'ui') ? historyText(parts) : content,
    }))
}

interface StartedTurn {
  message: string
  replyId: string | undefined
  history: Message[]
}

export async function startUserTurn(
  res: Response,
  conversationId: string,
  history: db.FirestoreMessage[],
  message: string,
  v2: boolean,
  clientMessageId: string | undefined
): Promise<StartedTurn | undefined> {
  const plan = planTurn(history, clientMessageId)
  if (plan.kind === 'answered') {
    const body: AlreadySentResponse = { error: 'Message already sent', conversationId }
    res.status(409).json(body)
    return undefined
  }
  if (plan.kind === 'rerun') {
    return { message: plan.message, replyId: plan.replyId, history: toModelHistory(plan.earlier) }
  }
  const replyId = await addUserTurn(conversationId, message, v2, clientMessageId)
  return { message, replyId, history: toModelHistory(history) }
}
