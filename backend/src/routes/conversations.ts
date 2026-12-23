import { Router } from 'express'
import type { Request, Response } from 'express'
import type { AIProvider, TitleGenerator, FunctionExecutor, Message } from '../providers/AIProvider'
import type {
  CreateConversationRequest,
  SendMessageRequest,
  ConversationSummary,
  MessageResponse,
  SSEEvent,
  ErrorResponse,
} from '../models/api'
import * as db from '../services/firestore'
import { createFunctionExecutor } from '../tools/registry'
import { requireUid } from '../middleware/auth'
import { startActiveObservation, propagateAttributes } from '@langfuse/tracing'
import { flushLangfuse, errorMessage, toTraceValue } from '../config/langfuse'
import {
  PartAssembler,
  degradedForStorage,
  historyText,
  uiFallbackText,
  withUiFallbacks,
} from '../core/parts'
import type { AssistantMessageData } from '../core/parts'
import type { EndReason, PartEvent } from '../core/parts'
import type { NoticeKind } from '../core/notices'
import { inlineNotice } from '../core/notices'
import type { StreamItem, TurnOptions } from '../providers/AIProvider'
import { OUTPUT_MODES, resolveOutputMode } from '../ui/outputMode'
import type { OutputMode } from '../ui/outputMode'

export interface PendingReplyWait {
  timeoutMs: number
  pollMs: number
}

export interface ConversationsRouterOptions {
  protocolV2: boolean
  activity?: boolean
  reasoning?: boolean
  sources?: boolean
  ui?: boolean
  outputModes?: OutputMode[]
  pendingReply?: PendingReplyWait
}

const DEFAULT_PENDING_REPLY_WAIT: PendingReplyWait = { timeoutMs: 10_000, pollMs: 250 }
const PENDING_REPLY_MAX_AGE_MS = 2 * 60_000

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function awaitsReply(last: db.FirestoreMessage | undefined): boolean {
  if (last?.role !== 'user' || !last.replyId) return false
  return Date.now() - Date.parse(last.createdAt) < PENDING_REPLY_MAX_AGE_MS
}

async function settledHistory(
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

async function addUserTurn(
  conversationId: string,
  message: string,
  v2: boolean
): Promise<string | undefined> {
  if (!v2) {
    await db.addMessage(conversationId, 'user', message)
    return undefined
  }
  const replyId = db.newMessageId(conversationId)
  await db.addUserMessage(conversationId, message, replyId)
  return replyId
}

interface PartFeatures {
  activity: boolean
  reasoning: boolean
  sources: boolean
  ui: boolean
}

interface SSEStream {
  readonly v2: boolean
  readonly activity: boolean
  readonly features: PartFeatures
  readonly uiComponents: string[]
  send(event: SSEEvent): void
}

function declaredComponents(value: unknown): string[] {
  if (typeof value !== 'string') return []
  return value
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
}

function requestedComponents(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((name): name is string => typeof name === 'string')
}

function openSSE(
  res: Response,
  v2: boolean,
  features: PartFeatures,
  components: unknown
): SSEStream {
  let seq = 0
  return {
    v2,
    activity: v2 && features.activity,
    features: {
      activity: v2 && features.activity,
      reasoning: v2 && features.reasoning,
      sources: v2 && features.sources,
      ui: v2 && features.ui,
    },
    uiComponents: requestedComponents(components),
    send(event) {
      if (res.writableEnded || res.destroyed) return
      const id = v2 ? `id: ${++seq}\n` : ''
      res.write(`${id}data: ${JSON.stringify(event)}\n\n`)
    },
  }
}

function makeExecutor(uid: string, conversationId: string, sse: SSEStream): FunctionExecutor {
  return createFunctionExecutor({
    uid,
    conversationId,
    emitProgress: (message) => {
      if (!sse.activity) sse.send({ type: 'progress', message })
    },
  })
}

function clientDisconnectSignal(res: Response): AbortSignal {
  const abort = new AbortController()
  if (res.destroyed) abort.abort()
  res.on('close', () => {
    if (!res.writableEnded) abort.abort()
  })
  return abort.signal
}

function inlineText(item: StreamItem): string | undefined {
  if (typeof item === 'string') return item
  if (item.type === 'notice') return inlineNotice(item.text)
  if (item.type === 'ui') return uiFallbackText(item.fallbackText)
  return undefined
}

const NOTICE_END_REASON: Partial<Record<NoticeKind, EndReason>> = {
  truncated: 'max_tokens',
  step_limit: 'step_limit',
  deadline: 'deadline',
}

function partEvents(
  parts: PartAssembler,
  item: StreamItem,
  features: PartFeatures,
  components: string[]
): PartEvent[] {
  if (typeof item !== 'string') {
    if (item.type === 'reasoning') return features.reasoning ? parts.reasoning(item.text) : []
    if (item.type === 'sources') return features.sources ? parts.sources(item) : []
    if (item.type === 'ui' && features.ui && components.includes(item.component)) {
      return parts.ui(item)
    }
  }
  if (features.activity && typeof item !== 'string') {
    if (item.type === 'activity') return parts.activity(item)
    if (item.type === 'notice') return parts.notice(item.kind, item.text)
  }
  const text = inlineText(item)
  return text ? parts.text(text) : []
}

interface TurnResult {
  content: string
}

interface Turn {
  conversationId: string
  history: Message[]
  message: string
  executeFn: FunctionExecutor
  outputMode: OutputMode
  requestedMode: OutputMode
}

function turnOptions(turn: Turn): TurnOptions {
  return { outputMode: turn.outputMode, requestedMode: turn.requestedMode }
}

async function streamV1(sse: SSEStream, ai: AIProvider, turn: Turn): Promise<TurnResult> {
  let fullText = ''
  let suggestions: string[] | undefined
  for await (const item of ai.chatStream(
    turn.history,
    turn.message,
    turn.executeFn,
    undefined,
    turnOptions(turn)
  )) {
    if (typeof item !== 'string' && item.type === 'suggestions') {
      suggestions = item.items
      sse.send({ type: 'suggestions', items: item.items })
      continue
    }
    const text = inlineText(item)
    if (text) {
      fullText += text
      sse.send({ type: 'chunk', text })
    }
  }
  await db.addMessage(turn.conversationId, 'assistant', fullText, suggestions)
  await db.updateConversationLastMessage(turn.conversationId, fullText)
  sse.send({ type: 'done' })
  return { content: fullText }
}

async function storeAssistantMessage(
  conversationId: string,
  messageId: string,
  message: AssistantMessageData
): Promise<AssistantMessageData> {
  try {
    await db.addAssistantMessage(conversationId, messageId, message)
    return message
  } catch (err) {
    console.error('[conversations] storing the reply failed; storing a plain-text copy', err)
    const degraded = degradedForStorage(message)
    await db.addAssistantMessage(conversationId, messageId, degraded)
    return degraded
  }
}

async function streamV2(
  sse: SSEStream,
  ai: AIProvider,
  signal: AbortSignal,
  messageId: string,
  turn: Turn
): Promise<TurnResult> {
  sse.send({ type: 'message.start', messageId })
  const parts = new PartAssembler()
  let suggestions: string[] | undefined
  let endReason: EndReason | undefined
  try {
    for await (const item of ai.chatStream(
      turn.history,
      turn.message,
      turn.executeFn,
      signal,
      turnOptions(turn)
    )) {
      if (typeof item !== 'string' && item.type === 'notice') {
        endReason = NOTICE_END_REASON[item.kind] ?? endReason
      }
      if (typeof item !== 'string' && item.type === 'suggestions') {
        for (const event of parts.close()) sse.send(event)
        suggestions = item.items
        sse.send({ type: 'suggestions', items: item.items })
        continue
      }
      for (const event of partEvents(parts, item, sse.features, sse.uiComponents)) sse.send(event)
    }
  } catch (err) {
    parts.close('error')
    await storeAssistantMessage(turn.conversationId, messageId, {
      content: parts.content,
      parts: parts.storedParts,
      status: 'error',
      outputMode: turn.outputMode,
    })
    throw err
  }
  const unfinished = signal.aborted || endReason === 'deadline' ? 'error' : 'done'
  for (const event of parts.close(unfinished)) sse.send(event)
  const status = signal.aborted ? 'interrupted' : 'complete'
  const stored = await storeAssistantMessage(turn.conversationId, messageId, {
    content: parts.content,
    parts: parts.storedParts,
    status,
    ...(suggestions && { suggestions }),
    outputMode: turn.outputMode,
  })
  await db.updateConversationLastMessage(turn.conversationId, stored.content)
  const reason: EndReason | undefined = signal.aborted ? 'cancelled' : endReason
  sse.send({ type: 'message.end', status, ...(reason && { reason }) })
  return { content: parts.content }
}

function beginSSE(res: Response) {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
}

async function streamAndPersist(opts: {
  disconnected: AbortSignal
  sse: SSEStream
  ai: AIProvider
  uid: string
  conversationId: string
  history: Message[]
  message: string
  replyId: string | undefined
  outputMode: OutputMode
  requestedMode: OutputMode
}): Promise<void> {
  const { disconnected, sse, ai, uid, conversationId, history, message, replyId } = opts
  if (!sse.activity) sse.send({ type: 'progress', message: 'Analyzing your message...' })

  const executeFn = makeExecutor(uid, conversationId, sse)
  const turn: Turn = {
    conversationId,
    history,
    message,
    executeFn,
    outputMode: ai.effectiveMode(opts.outputMode),
    requestedMode: opts.requestedMode,
  }
  const cancelled = new AbortController()
  const stopWatching = replyId
    ? db.watchTurnCancel(conversationId, replyId, () => cancelled.abort())
    : () => {}
  const signal = AbortSignal.any([disconnected, cancelled.signal])

  try {
    await traceTurn({ sse, ai, signal, replyId, turn })
  } finally {
    stopWatching()
  }
}

async function traceTurn(opts: {
  sse: SSEStream
  ai: AIProvider
  signal: AbortSignal
  replyId: string | undefined
  turn: Turn
}): Promise<void> {
  const { sse, ai, signal, replyId, turn } = opts
  const { conversationId, message } = turn
  await startActiveObservation('chat', async (span) => {
    const metadata = {
      conversationId,
      outputMode: turn.outputMode,
      requestedMode: turn.requestedMode,
    }
    await propagateAttributes({ metadata }, async () => {
      span.setTraceIO({ input: toTraceValue(message) })
      span.update({ input: toTraceValue(message) })
      try {
        const { content } = replyId
          ? await streamV2(sse, ai, signal, replyId, turn)
          : await streamV1(sse, ai, turn)
        span.setTraceIO({ output: toTraceValue(content) })
        span.update({ output: toTraceValue(content) })
      } catch (err) {
        span.update({
          level: 'ERROR',
          statusMessage: errorMessage(err),
        })
        throw err
      }
    })
  })
}

async function withSSEErrorHandling(
  res: Response,
  sse: SSEStream,
  work: () => Promise<void>
): Promise<void> {
  try {
    await work()
  } catch (err) {
    console.error(err)
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error' } as ErrorResponse)
    } else {
      sse.send({ type: 'error', message: 'Internal server error' })
    }
  } finally {
    try {
      await flushLangfuse()
    } catch (err) {
      console.error('[langfuse] flush failed:', err)
    }
    if (!res.writableEnded) res.end()
  }
}

function jsonHandler<P>(
  fn: (req: Request<P>, res: Response) => Promise<void>
): (req: Request<P>, res: Response) => Promise<void> {
  return async (req, res) => {
    try {
      await fn(req, res)
    } catch (err) {
      console.error(err)
      res.status(500).json({ error: 'Internal server error' })
    }
  }
}

export function createConversationsRouter(
  ai: AIProvider,
  titleGen: TitleGenerator,
  options: ConversationsRouterOptions = { protocolV2: false }
): Router {
  const router = Router()
  const wantsV2 = (protocol: number | undefined) => options.protocolV2 && protocol === 2
  const pendingReply = options.pendingReply ?? DEFAULT_PENDING_REPLY_WAIT
  const outputModes = options.outputModes ?? ['tools']
  const outputModeOf = (value: unknown) => resolveOutputMode(value, outputModes)
  const turnModeOf = (sse: SSEStream, value: unknown) => (sse.v2 ? outputModeOf(value) : 'tools')
  const requestedModeOf = (value: unknown) => resolveOutputMode(value, OUTPUT_MODES)
  const features: PartFeatures = {
    activity: options.activity ?? false,
    reasoning: options.reasoning ?? false,
    sources: options.sources ?? false,
    ui: options.ui ?? false,
  }

  router.post<Record<string, never>, unknown, CreateConversationRequest>('/', async (req, res) => {
    const disconnected = clientDisconnectSignal(res)
    const { message, protocol, components } = req.body
    if (!message?.trim()) {
      res.status(400).json({ error: 'message is required' } as ErrorResponse)
      return
    }
    const title = await titleGen.generateTitle(message)
    const sse = openSSE(res, wantsV2(protocol), features, components)
    const outputMode = turnModeOf(sse, req.body.outputMode)
    await withSSEErrorHandling(res, sse, async () => {
      const uid = requireUid(req)
      const conversationId = await db.createConversation(uid, title, outputMode)
      const replyId = await addUserTurn(conversationId, message, sse.v2)

      beginSSE(res)
      sse.send({ type: 'meta', ...(sse.v2 && { v: 2 }), conversationId, title })

      await streamAndPersist({
        disconnected,
        sse,
        ai,
        uid,
        conversationId,
        history: [],
        message,
        replyId,
        outputMode,
        requestedMode: requestedModeOf(req.body.outputMode),
      })
    })
  })

  router.post<{ id: string }, unknown, SendMessageRequest>('/:id/messages', async (req, res) => {
    const disconnected = clientDisconnectSignal(res)
    const { message, protocol, components } = req.body
    const { id } = req.params
    if (!message?.trim()) {
      res.status(400).json({ error: 'message is required' } as ErrorResponse)
      return
    }
    const sse = openSSE(res, wantsV2(protocol), features, components)
    const outputMode = turnModeOf(sse, req.body.outputMode)
    await withSSEErrorHandling(res, sse, async () => {
      const uid = requireUid(req)
      const conversation = await db.getConversation(id, uid)
      if (!conversation) {
        res.status(404).json({ error: 'Conversation not found' } as ErrorResponse)
        return
      }
      if (sse.v2 && outputMode !== outputModeOf(conversation.outputMode)) {
        await db.setConversationOutputMode(id, outputMode)
      }
      const history = await settledHistory(id, pendingReply)
      const aiHistory = history
        .filter((m) => m.role === 'user' || m.content.trim() !== '')
        .map(({ role, content, parts }) => ({
          role,
          content: parts?.some((p) => p.type === 'ui') ? historyText(parts) : content,
        }))
      const replyId = await addUserTurn(id, message, sse.v2)

      beginSSE(res)

      await streamAndPersist({
        disconnected,
        sse,
        ai,
        uid,
        conversationId: id,
        history: aiHistory,
        message,
        replyId,
        outputMode,
        requestedMode: requestedModeOf(req.body.outputMode),
      })
    })
  })

  router.post(
    '/:id/messages/:messageId/cancel',
    jsonHandler<{ id: string; messageId: string }>(async (req, res) => {
      const uid = requireUid(req)
      const { id, messageId } = req.params
      const conversation = await db.getConversation(id, uid)
      if (!conversation) {
        res.status(404).json({ error: 'Conversation not found' })
        return
      }
      await db.requestTurnCancel(id, messageId)
      res.status(204).send()
    })
  )

  router.get(
    '/',
    jsonHandler(async (req, res) => {
      const uid = requireUid(req)
      const conversations = await db.listConversations(uid)
      const summaries: ConversationSummary[] = conversations.map((c) => ({
        id: c.id,
        title: c.title,
        lastMessage: c.lastMessage,
        updatedAt: c.updatedAt.toDate().toISOString(),
        outputMode: outputModeOf(c.outputMode),
      }))
      res.json(summaries)
    })
  )

  router.get(
    '/:id/messages',
    jsonHandler<{ id: string }>(async (req, res) => {
      const uid = requireUid(req)
      const { id } = req.params
      const conversation = await db.getConversation(id, uid)
      if (!conversation) {
        res.status(404).json({ error: 'Conversation not found' })
        return
      }
      const components = declaredComponents(req.query.components)
      const messages: MessageResponse[] = (await db.getMessages(id)).map((message) =>
        message.parts ? { ...message, parts: withUiFallbacks(message.parts, components) } : message
      )
      res.json(messages)
    })
  )

  router.delete(
    '/:id',
    jsonHandler<{ id: string }>(async (req, res) => {
      const uid = requireUid(req)
      const { id } = req.params
      const conversation = await db.getConversation(id, uid)
      if (!conversation) {
        res.status(404).json({ error: 'Conversation not found' })
        return
      }
      await db.deleteConversation(id)
      res.status(204).send()
    })
  )

  return router
}
