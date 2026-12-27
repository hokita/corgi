import { auth } from './firebase'
import { BUILD_ID } from './buildId'
import type { Conversation, Message, MessageEnd, PartEvent } from './types'
import type { OutputMode } from './outputMode'
import type { UiAction } from '@shared-ui/actions'
import { openUiLibraryEnabled } from './components/genui/openuiFlag'
import { a2uiCatalogEnabled } from './components/genui/a2uiFlag'
import { MessageAlreadySentError, alreadySentConversation } from './messageAlreadySent'

const RENDERABLE_COMPONENTS = [
  'table',
  'bar_chart',
  'line_chart',
  'flowchart',
  'state_diagram',
  'sequence_diagram',
  'flashcards',
]

function renderableComponents(): string[] {
  return [
    ...RENDERABLE_COMPONENTS,
    ...(openUiLibraryEnabled() ? ['openui'] : []),
    ...(a2uiCatalogEnabled() ? ['a2ui'] : []),
  ]
}

const BASE_URL = import.meta.env.VITE_API_URL ?? ''

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = await auth.currentUser?.getIdToken()
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Corgi-Build': BUILD_ID,
      ...options?.headers,
    },
  })
  if (!res.ok) throw new Error(`API error: ${res.status}`)
  if (res.status === 204) return undefined as T
  return res.json()
}

export interface StreamCallbacks {
  onMeta?: (meta: { conversationId: string; title: string }) => void
  onChunk: (text: string) => void
  onSuggestions?: (items: string[]) => void
  onProgress?: (message: string) => void
  onAccepted?: () => void
  onMessageStart?: (messageId: string) => void
  onPart?: (event: PartEvent) => void
  onMessageEnd?: (end: MessageEnd) => void
  onDone: () => void
  onError: (message: string) => void
}

type StreamEvent =
  | { type: 'chunk'; text: string }
  | { type: 'meta'; conversationId: string; title: string }
  | { type: 'suggestions'; items: string[] }
  | { type: 'progress'; message: string }
  | { type: 'done' }
  | { type: 'error'; message: string }
  | { type: 'message.start'; messageId: string }
  | PartEvent
  | ({ type: 'message.end' } & MessageEnd)

async function streamRequest(
  path: string,
  body: unknown,
  callbacks: StreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  try {
    await readStream(path, body, callbacks, signal)
  } catch (err) {
    if (signal?.aborted) return
    throw err
  }
}

function dispatch(event: StreamEvent, callbacks: StreamCallbacks): boolean {
  switch (event.type) {
    case 'chunk':
      callbacks.onChunk(event.text)
      return false
    case 'meta':
      callbacks.onMeta?.({ conversationId: event.conversationId, title: event.title })
      return false
    case 'suggestions':
      callbacks.onSuggestions?.(event.items)
      return false
    case 'progress':
      callbacks.onProgress?.(event.message)
      return false
    case 'message.start':
      callbacks.onMessageStart?.(event.messageId)
      return false
    case 'part.start':
    case 'part.delta':
    case 'part.end':
      callbacks.onPart?.(event)
      return false
    case 'message.end':
      callbacks.onMessageEnd?.({
        status: event.status,
        ...(event.reason && { reason: event.reason }),
      })
      callbacks.onDone()
      return true
    case 'done':
      callbacks.onDone()
      return true
    case 'error':
      callbacks.onError(event.message)
      return true
  }
}

async function readStream(
  path: string,
  body: unknown,
  callbacks: StreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  const token = await auth.currentUser?.getIdToken()
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Corgi-Build': BUILD_ID,
    },
    body: JSON.stringify(body),
    signal,
  })
  if (res.status === 409) {
    const conversationId = await alreadySentConversation(res)
    if (conversationId) throw new MessageAlreadySentError(conversationId)
  }
  if (!res.ok) throw new Error(`API error: ${res.status}`)
  callbacks.onAccepted?.()

  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let terminated = false

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue
      const event = JSON.parse(line.slice(6)) as StreamEvent
      if (dispatch(event, callbacks)) terminated = true
    }
  }

  if (!terminated) callbacks.onError('Connection lost before the response finished')
}

export const api = {
  listConversations: () => request<Conversation[]>('/api/conversations'),

  getMessages: (conversationId: string) =>
    request<Message[]>(
      `/api/conversations/${conversationId}/messages?components=${renderableComponents().join(',')}`
    ),

  createConversation: (
    message: string,
    outputMode: OutputMode,
    callbacks: StreamCallbacks,
    signal?: AbortSignal,
    clientMessageId?: string
  ) =>
    streamRequest(
      '/api/conversations',
      { message, protocol: 2, outputMode, components: renderableComponents(), clientMessageId },
      callbacks,
      signal
    ),

  sendMessage: (
    conversationId: string,
    message: string,
    outputMode: OutputMode,
    callbacks: StreamCallbacks,
    signal?: AbortSignal,
    clientMessageId?: string
  ) =>
    streamRequest(
      `/api/conversations/${conversationId}/messages`,
      { message, protocol: 2, outputMode, components: renderableComponents(), clientMessageId },
      callbacks,
      signal
    ),

  sendAction: (
    conversationId: string,
    action: UiAction,
    outputMode: OutputMode,
    callbacks: StreamCallbacks,
    signal?: AbortSignal,
    clientMessageId?: string
  ) =>
    streamRequest(
      `/api/conversations/${conversationId}/messages`,
      { action, protocol: 2, outputMode, components: renderableComponents(), clientMessageId },
      callbacks,
      signal
    ),

  cancelTurn: (conversationId: string, messageId: string) =>
    request<void>(`/api/conversations/${conversationId}/messages/${messageId}/cancel`, {
      method: 'POST',
    }),

  deleteConversation: (conversationId: string) =>
    request<void>(`/api/conversations/${conversationId}`, { method: 'DELETE' }),
}
