import type { Response } from 'express'
import { fallbackTitle } from '../core/fallbackTitle'
import type { Message, TitleGenerator } from '../providers/AIProvider'
import type { AlreadySentResponse, SendMessageRequest } from '../models/api'
import type { OutputMode } from '../ui/outputMode'
import * as db from '../services/firestore'
import { isAlreadyExists } from '../services/firestoreErrors'
import { historyText } from '../core/parts'
import { formatActionMessage, parseUiAction } from '../ui/shared/actions'
import { isStoredTurn } from './turnPlan'

export interface PendingReplyWait {
  timeoutMs: number
}

export const DEFAULT_PENDING_REPLY_WAIT: PendingReplyWait = { timeoutMs: 10_000 }
const PENDING_REPLY_MAX_AGE_MS = 2 * 60_000

function awaitsReply(last: db.FirestoreMessage | undefined): boolean {
  if (last?.role !== 'user' || !last.replyId) return false
  return Date.now() - Date.parse(last.createdAt) < PENDING_REPLY_MAX_AGE_MS
}

async function replyStored(conversationId: string, timeoutMs: number): Promise<void> {
  let stopWatching = () => {}
  let timer: NodeJS.Timeout | undefined
  const stored = new Promise<void>((resolve) => {
    stopWatching = db.watchLastMessage(conversationId, (last) => {
      if (!awaitsReply(last)) resolve()
    })
  })
  const timedOut = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs)
  })
  await Promise.race([stored, timedOut])
  clearTimeout(timer)
  stopWatching()
}

export async function settledHistory(
  conversationId: string,
  wait: PendingReplyWait
): Promise<db.FirestoreMessage[]> {
  const history = await db.getMessages(conversationId)
  if (!awaitsReply(history[history.length - 1])) return history
  await replyStored(conversationId, wait.timeoutMs)
  return db.getMessages(conversationId)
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
  if (isStoredTurn(history, clientMessageId)) return alreadySent(res, conversationId)
  try {
    const replyId = await addUserTurn(conversationId, message, v2, clientMessageId)
    return { message, replyId, history: toModelHistory(history) }
  } catch (err) {
    if (isAlreadyExists(err)) return alreadySent(res, conversationId)
    throw err
  }
}

function alreadySent(res: Response, conversationId: string): undefined {
  const body: AlreadySentResponse = { error: 'Message already sent', conversationId }
  res.status(409).json(body)
  return undefined
}

interface OpenedConversation {
  conversationId: string
  title: string
  history: db.FirestoreMessage[]
}

export async function openNewConversation(opts: {
  uid: string
  message: string
  outputMode: OutputMode
  clientMessageId: string | undefined
  titleGen: TitleGenerator
  pendingReply: PendingReplyWait
}): Promise<OpenedConversation> {
  const { uid, message, outputMode, clientMessageId, titleGen, pendingReply } = opts
  if (!clientMessageId) {
    const title = await titleGen.generateTitle(message)
    const conversationId = await db.createConversation(uid, title, outputMode)
    return { conversationId, title, history: [] }
  }
  const reserved = await db.reserveConversation(
    uid,
    clientMessageId,
    outputMode,
    fallbackTitle(message)
  )
  const needsName = reserved.created || !reserved.title
  const title = needsName ? await titleGen.generateTitle(message) : reserved.title
  if (needsName) await db.setConversationTitle(reserved.id, title)
  const history = reserved.created ? [] : await settledHistory(reserved.id, pendingReply)
  return { conversationId: reserved.id, title, history }
}
