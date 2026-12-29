import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import { log } from '../log'
import request from 'supertest'
import express from 'express'
import type { Request, Response, NextFunction } from 'express'
import type { OutputMode } from '../ui/outputMode'
import type { AIProvider, TitleGenerator, FunctionExecutor } from '../providers/AIProvider'
import type { StreamItem } from '../providers/AIProvider'
import { localServers } from '../testing/serveLocally'

vi.mock('../services/firestore', () => ({
  createConversation: vi.fn().mockResolvedValue('conv123'),
  reserveConversation: vi.fn().mockResolvedValue({ id: 'conv123', created: true, title: 'Hi' }),
  setConversationTitle: vi.fn().mockResolvedValue(undefined),
  getConversation: vi.fn().mockResolvedValue({
    id: 'conv123',
    uid: 'u1',
    title: 'Hello world',
    lastMessage: '',
    createdAt: null,
    updatedAt: null,
  }),
  listConversations: vi.fn().mockResolvedValue([
    {
      id: 'conv123',
      uid: 'u1',
      title: 'Hello world',
      lastMessage: 'Hi',
      updatedAt: { toDate: () => new Date('2024-01-01') },
    },
  ]),
  addMessage: vi.fn().mockResolvedValue(undefined),
  newMessageId: vi.fn().mockReturnValue('m1'),
  addUserMessage: vi.fn().mockResolvedValue(undefined),
  addAssistantMessage: vi.fn().mockResolvedValue(undefined),
  getMessages: vi
    .fn()
    .mockResolvedValue(
      [] as Array<{ role: 'user' | 'assistant'; content: string; createdAt: string }>
    ),
  updateConversationLastMessage: vi.fn().mockResolvedValue(undefined),
  deleteConversation: vi.fn().mockResolvedValue(undefined),
  requestTurnCancel: vi.fn().mockResolvedValue(undefined),
  setConversationOutputMode: vi.fn().mockResolvedValue(undefined),
  watchTurnCancel: vi.fn().mockReturnValue(() => {}),
  watchLastMessage: vi.fn().mockReturnValue(() => {}),
  saveEnglishMistake: vi.fn().mockResolvedValue(undefined),
  listEnglishMistakes: vi.fn().mockResolvedValue([]),
}))

vi.mock('../services/hnCache', () => ({
  getHNStories: vi
    .fn()
    .mockResolvedValue([
      { id: '1', title: 'Test Story', url: 'https://example.com', points: 100, comments: 10 },
    ]),
}))

import { createConversationsRouter } from './conversations'
import * as firestoreService from '../services/firestore'
import type { EnglishMistakeDoc } from '../models/api'
import * as hnCacheService from '../services/hnCache'

async function* defaultStream() {
  yield 'AI reply'
}

let capturedExecuteFn: FunctionExecutor | undefined

const mockAI: AIProvider = {
  effectiveMode: vi.fn((mode: OutputMode) => mode),
  chatStream: vi.fn().mockImplementation((_history, _msg, executeFn: FunctionExecutor) => {
    capturedExecuteFn = executeFn
    return defaultStream()
  }),
}

const mockTitleGen: TitleGenerator = {
  generateTitle: vi.fn().mockResolvedValue('Mock Title'),
}

function mockAuth(req: Request, _: Response, next: NextFunction) {
  req.uid = 'u1'
  next()
}

const appHandler = express()
appHandler.use(express.json())
appHandler.use('/api/conversations', mockAuth, createConversationsRouter(mockAI, mockTitleGen))

const appV2Handler = express()
appV2Handler.use(express.json())
appV2Handler.use(
  '/api/conversations',
  mockAuth,
  createConversationsRouter(mockAI, mockTitleGen, { protocolV2: true })
)

const appV2FastHandler = express()
appV2FastHandler.use(express.json())
appV2FastHandler.use(
  '/api/conversations',
  mockAuth,
  createConversationsRouter(mockAI, mockTitleGen, {
    protocolV2: true,
    pendingReply: { timeoutMs: 60 },
  })
)

const appActivityHandler = express()
appActivityHandler.use(express.json())
appActivityHandler.use(
  '/api/conversations',
  mockAuth,
  createConversationsRouter(mockAI, mockTitleGen, { protocolV2: true, activity: true })
)

const appUiHandler = express()
appUiHandler.use(express.json())
appUiHandler.use(
  '/api/conversations',
  mockAuth,
  createConversationsRouter(mockAI, mockTitleGen, { protocolV2: true, ui: true })
)

const appReasoningSourcesHandler = express()
appReasoningSourcesHandler.use(express.json())
appReasoningSourcesHandler.use(
  '/api/conversations',
  mockAuth,
  createConversationsRouter(mockAI, mockTitleGen, {
    protocolV2: true,
    reasoning: true,
    sources: true,
  })
)

const { serve, closeAll } = localServers()

let app: string
let appV2: string
let appV2Fast: string
let appActivity: string
let appUi: string
let appReasoningSources: string

beforeAll(async () => {
  app = await serve(appHandler)
  appV2 = await serve(appV2Handler)
  appV2Fast = await serve(appV2FastHandler)
  appActivity = await serve(appActivityHandler)
  appUi = await serve(appUiHandler)
  appReasoningSources = await serve(appReasoningSourcesHandler)
})

afterAll(closeAll)

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(firestoreService.newMessageId).mockReturnValue('m1')
  vi.mocked(firestoreService.getMessages).mockResolvedValue([])
  vi.mocked(firestoreService.reserveConversation).mockResolvedValue({
    id: 'conv123',
    created: true,
    title: 'Hi',
  })
  capturedExecuteFn = undefined
  vi.mocked(mockAI.chatStream).mockImplementation((_history, _msg, executeFn: FunctionExecutor) => {
    capturedExecuteFn = executeFn
    return defaultStream()
  })
  vi.mocked(mockTitleGen.generateTitle).mockResolvedValue('Mock Title')
})

function parseSSE(text: string): Array<{ type: string; [key: string]: unknown }> {
  return text
    .split('\n')
    .filter((l) => l.startsWith('data: '))
    .map((l) => JSON.parse(l.slice(6)))
}

describe('POST /api/conversations', () => {
  it('streams meta, chunk, and done events', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, executeFn) => {
      capturedExecuteFn = executeFn
      return (async function* () {
        yield 'Hello'
        yield ' world'
      })()
    })
    const res = await request(app)
      .post('/api/conversations')
      .send({ message: 'Hello world' })
      .buffer(true)
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toContain('text/event-stream')
    const events = parseSSE(res.text)
    expect(events[0]).toEqual({ type: 'meta', conversationId: 'conv123', title: 'Mock Title' })
    expect(events).toContainEqual({ type: 'chunk', text: 'Hello' })
    expect(events).toContainEqual({ type: 'chunk', text: ' world' })
    expect(events[events.length - 1]).toEqual({ type: 'done' })
  })

  it('returns 400 JSON when message is missing', async () => {
    const res = await request(app).post('/api/conversations').send({})
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('message is required')
  })

  it('uses AI-generated title from titleGen', async () => {
    vi.mocked(mockTitleGen.generateTitle).mockResolvedValueOnce('Learning Japanese')
    await request(app)
      .post('/api/conversations')
      .send({ message: 'I want to learn Japanese' })
      .buffer(true)
    expect(mockTitleGen.generateTitle).toHaveBeenCalledWith('I want to learn Japanese')
    expect(firestoreService.createConversation).toHaveBeenCalledWith(
      'u1',
      'Learning Japanese',
      'tools'
    )
  })

  it('saves full accumulated assistant message to Firestore', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, executeFn) => {
      capturedExecuteFn = executeFn
      return (async function* () {
        yield 'Hello'
        yield ' world'
      })()
    })
    await request(app).post('/api/conversations').send({ message: 'Hi' }).buffer(true)
    expect(firestoreService.addMessage).toHaveBeenCalledWith(
      'conv123',
      'assistant',
      'Hello world',
      undefined
    )
  })

  it('emits suggestions SSE event when AI yields suggestions', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, executeFn) => {
      capturedExecuteFn = executeFn
      return (async function* (): AsyncIterable<StreamItem> {
        yield 'Here are your options:'
        yield { type: 'suggestions', items: ['Yes', 'No'] }
      })()
    })
    const res = await request(app)
      .post('/api/conversations')
      .send({ message: 'Give me options' })
      .buffer(true)
    const events = parseSSE(res.text)
    expect(events).toContainEqual({ type: 'suggestions', items: ['Yes', 'No'] })
  })

  it('saves suggestions to Firestore with assistant message', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, executeFn) => {
      capturedExecuteFn = executeFn
      return (async function* (): AsyncIterable<StreamItem> {
        yield 'Choose:'
        yield { type: 'suggestions', items: ['Yes', 'No'] }
      })()
    })
    await request(app).post('/api/conversations').send({ message: 'Give me options' }).buffer(true)
    expect(firestoreService.addMessage).toHaveBeenCalledWith('conv123', 'assistant', 'Choose:', [
      'Yes',
      'No',
    ])
  })

  it('emits progress events around the response', async () => {
    const res = await request(app)
      .post('/api/conversations')
      .send({ message: 'Hello' })
      .buffer(true)
    const events = parseSSE(res.text)
    const progressEvents = events.filter((e) => e.type === 'progress')
    expect(progressEvents[0]).toEqual({ type: 'progress', message: 'Analyzing your message...' })
  })

  it('executor saves english mistake to Firestore and returns saved result', async () => {
    const mistakeData = {
      originalText: 'I go to school yesterday.',
      correctedText: 'I went to school yesterday.',
      category: 'grammar',
      severity: 'medium',
      patternKey: 'past_tense_for_past_action',
      type: 'mistake',
    }
    await request(app).post('/api/conversations').send({ message: 'Hi' }).buffer(true)
    const result = await capturedExecuteFn!('save_english_mistake', mistakeData)
    expect(firestoreService.saveEnglishMistake).toHaveBeenCalledWith('u1', 'conv123', mistakeData)
    expect(result).toEqual({ result: 'saved' })
  })

  it('executor emits progress SSE when saving english mistake', async () => {
    const mistakeData = {
      originalText: 'I go to school yesterday.',
      correctedText: 'I went to school yesterday.',
      category: 'grammar',
      severity: 'medium',
      patternKey: 'past_tense_for_past_action',
      type: 'mistake',
    }
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, executeFn) => {
      capturedExecuteFn = executeFn
      return (async function* () {
        await executeFn('save_english_mistake', mistakeData)
        yield 'Good effort!'
      })()
    })
    const res = await request(app)
      .post('/api/conversations')
      .send({ message: 'I go to school yesterday.' })
      .buffer(true)
    const events = parseSSE(res.text)
    expect(events).toContainEqual({ type: 'progress', message: 'Saving learning point...' })
  })

  it('executor fetches mistakes from Firestore when called with get_english_mistakes', async () => {
    const mockMistakes: EnglishMistakeDoc[] = [
      {
        id: 'm1',
        originalText: 'I go',
        correctedText: 'I went',
        category: 'grammar',
        severity: 'medium',
        patternKey: 'past_tense',
        type: 'mistake',
        uid: 'u1',
        conversationId: 'conv123',
        createdAt: '2026-06-27T00:00:00.000Z',
      },
    ]
    vi.mocked(firestoreService.listEnglishMistakes).mockResolvedValueOnce(mockMistakes)
    await request(app).post('/api/conversations').send({ message: 'Hi' }).buffer(true)
    const result = await capturedExecuteFn!('get_english_mistakes', {
      startDate: '2026-06-27',
      category: 'grammar',
    })
    expect(firestoreService.listEnglishMistakes).toHaveBeenCalledWith('u1', {
      startDate: '2026-06-27',
      category: 'grammar',
    })
    expect(result).toEqual({ mistakes: mockMistakes })
  })

  it('executor emits progress SSE when fetching mistakes', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, executeFn) => {
      capturedExecuteFn = executeFn
      return (async function* () {
        await executeFn('get_english_mistakes', {})
        yield 'Here are your mistakes.'
      })()
    })
    const res = await request(app)
      .post('/api/conversations')
      .send({ message: 'Show my mistakes' })
      .buffer(true)
    const events = parseSSE(res.text)
    expect(events).toContainEqual({ type: 'progress', message: 'Fetching your mistakes...' })
  })

  it('executor fetches HN stories and returns format instructions for get_hacker_news_briefing', async () => {
    await request(app).post('/api/conversations').send({ message: 'Hi' }).buffer(true)
    const result = (await capturedExecuteFn!('get_hacker_news_briefing', {})) as {
      stories: unknown[]
      format_instructions: string
    }
    expect(hnCacheService.getHNStories).toHaveBeenCalled()
    expect(result.stories).toEqual([
      { id: '1', title: 'Test Story', url: 'https://example.com', points: 100, comments: 10 },
    ])
    expect(result.format_instructions).toContain('Morning Coffee Briefing')
  })

  it('executor returns an error payload instead of throwing when a tool fails', async () => {
    vi.mocked(hnCacheService.getHNStories).mockRejectedValueOnce(
      new Error('Algolia HN API responded with 503')
    )
    const logError = vi.spyOn(log, 'error').mockImplementation(() => {})
    await request(app).post('/api/conversations').send({ message: 'Hi' }).buffer(true)
    const result = await capturedExecuteFn!('get_hacker_news_briefing', {})
    expect(result).toEqual({ error: 'Algolia HN API responded with 503' })
    expect(logError).toHaveBeenCalledWith('tools.failed', {
      tool: 'get_hacker_news_briefing',
      error: expect.any(Error),
    })
    logError.mockRestore()
  })

  it('executor emits progress SSE when fetching HN briefing', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, executeFn) => {
      capturedExecuteFn = executeFn
      return (async function* () {
        await executeFn('get_hacker_news_briefing', {})
        yield 'Here is your briefing.'
      })()
    })
    const res = await request(app)
      .post('/api/conversations')
      .send({ message: 'Give me the HN briefing' })
      .buffer(true)
    const events = parseSSE(res.text)
    expect(events).toContainEqual({
      type: 'progress',
      message: 'Fetching Hacker News front page...',
    })
  })
})

describe('POST /api/conversations/:id/messages', () => {
  it('streams chunk and done events', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, executeFn) => {
      capturedExecuteFn = executeFn
      return (async function* () {
        yield 'AI reply'
      })()
    })
    const res = await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Follow up' })
      .buffer(true)
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toContain('text/event-stream')
    const events = parseSSE(res.text)
    expect(events).toContainEqual({ type: 'chunk', text: 'AI reply' })
    expect(events[events.length - 1]).toEqual({ type: 'done' })
  })

  it('returns 404 JSON when conversation not found', async () => {
    vi.mocked(firestoreService.getConversation).mockResolvedValueOnce(null)
    const res = await request(app)
      .post('/api/conversations/missing/messages')
      .send({ message: 'hi' })
    expect(res.status).toBe(404)
    expect(res.body.error).toBe('Conversation not found')
  })

  it('returns 400 JSON when message is missing', async () => {
    const res = await request(app).post('/api/conversations/conv123/messages').send({})
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('message is required')
  })

  it('saves full accumulated assistant message to Firestore', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, executeFn) => {
      capturedExecuteFn = executeFn
      return (async function* () {
        yield 'Hello'
        yield ' world'
      })()
    })
    await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Follow up' })
      .buffer(true)
    expect(firestoreService.addMessage).toHaveBeenCalledWith(
      'conv123',
      'assistant',
      'Hello world',
      undefined
    )
  })

  it('emits suggestions SSE event when AI yields suggestions', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, executeFn) => {
      capturedExecuteFn = executeFn
      return (async function* (): AsyncIterable<StreamItem> {
        yield 'Pick one:'
        yield { type: 'suggestions', items: ['Option A', 'Option B'] }
      })()
    })
    const res = await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Give me options' })
      .buffer(true)
    const events = parseSSE(res.text)
    expect(events).toContainEqual({ type: 'suggestions', items: ['Option A', 'Option B'] })
  })

  it('saves suggestions to Firestore with assistant message', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, executeFn) => {
      capturedExecuteFn = executeFn
      return (async function* (): AsyncIterable<StreamItem> {
        yield 'Choose:'
        yield { type: 'suggestions', items: ['Option A', 'Option B'] }
      })()
    })
    await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Give me options' })
      .buffer(true)
    expect(firestoreService.addMessage).toHaveBeenCalledWith('conv123', 'assistant', 'Choose:', [
      'Option A',
      'Option B',
    ])
  })

  it('emits progress events around the response', async () => {
    const res = await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hello' })
      .buffer(true)
    const events = parseSSE(res.text)
    const progressEvents = events.filter((e) => e.type === 'progress')
    expect(progressEvents[0]).toEqual({ type: 'progress', message: 'Analyzing your message...' })
  })

  it('executor saves english mistake to Firestore and returns saved result', async () => {
    const mistakeData = {
      originalText: 'I go to school yesterday.',
      correctedText: 'I went to school yesterday.',
      category: 'grammar',
      severity: 'medium',
      patternKey: 'past_tense_for_past_action',
      type: 'mistake',
    }
    await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi' })
      .buffer(true)
    const result = await capturedExecuteFn!('save_english_mistake', mistakeData)
    expect(firestoreService.saveEnglishMistake).toHaveBeenCalledWith('u1', 'conv123', mistakeData)
    expect(result).toEqual({ result: 'saved' })
  })

  it('executor fetches mistakes and emits progress for get_english_mistakes', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, executeFn) => {
      capturedExecuteFn = executeFn
      return (async function* () {
        await executeFn('get_english_mistakes', { startDate: '2026-06-27' })
        yield 'Here are your mistakes.'
      })()
    })
    const res = await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Show mistakes' })
      .buffer(true)
    expect(firestoreService.listEnglishMistakes).toHaveBeenCalledWith('u1', {
      startDate: '2026-06-27',
    })
    const events = parseSSE(res.text)
    expect(events).toContainEqual({ type: 'progress', message: 'Fetching your mistakes...' })
  })
})

describe('actions from interactive UI', () => {
  const action = {
    source: 'a2ui',
    name: 'Plan my trip',
    values: { budget: 'moderate', pace: 'relaxed' },
  }

  it('action becomes a visible user message "Plan my trip: budget=moderate, pace=relaxed"', async () => {
    const res = await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ action })
      .buffer(true)
    expect(res.status).toBe(200)
    expect(firestoreService.addMessage).toHaveBeenCalledWith(
      'conv123',
      'user',
      'Plan my trip: budget=moderate, pace=relaxed'
    )
    expect(vi.mocked(mockAI.chatStream).mock.calls[0][1]).toBe(
      'Plan my trip: budget=moderate, pace=relaxed'
    )
  })

  it('stores the action text as the user message of a protocol v2 turn', async () => {
    await request(appV2)
      .post('/api/conversations/conv123/messages')
      .send({ action, protocol: 2 })
      .buffer(true)
    expect(firestoreService.addUserMessage).toHaveBeenCalledWith(
      'conv123',
      'Plan my trip: budget=moderate, pace=relaxed',
      expect.any(String),
      undefined
    )
  })

  it('action over 4 KiB → 400', async () => {
    const res = await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ action: { ...action, values: { note: 'x'.repeat(5000) } } })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('action is too large')
    expect(mockAI.chatStream).not.toHaveBeenCalled()
  })

  it('rejects an invalid action with 400', async () => {
    const res = await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ action: { ...action, source: 'tools' } })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('invalid action')
  })

  it('rejects a request with both a message and an action', async () => {
    const res = await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'hi', action })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('send either message or action')
  })

  it('rejects an action that starts a new conversation', async () => {
    const res = await request(app).post('/api/conversations').send({ action })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('message is required')
    expect(firestoreService.createConversation).not.toHaveBeenCalled()
  })
})

describe('GET /api/conversations', () => {
  it('returns conversation list', async () => {
    const res = await request(app).get('/api/conversations')
    expect(res.status).toBe(200)
    expect(res.body).toHaveLength(1)
    expect(res.body[0].id).toBe('conv123')
  })
})

describe('GET /api/conversations/:id/messages', () => {
  it('returns messages array', async () => {
    vi.mocked(firestoreService.getMessages).mockResolvedValueOnce([
      { id: 'm1', role: 'user', content: 'Hello', createdAt: '2024-01-01T00:00:00.000Z' },
      { id: 'm2', role: 'assistant', content: 'Hi there', createdAt: '2024-01-01T00:00:01.000Z' },
    ])
    const res = await request(app).get('/api/conversations/conv123/messages')
    expect(res.status).toBe(200)
    expect(res.body).toHaveLength(2)
    expect(res.body[0].role).toBe('user')
  })
})

describe('DELETE /api/conversations/:id', () => {
  it('returns 204', async () => {
    const res = await request(app).delete('/api/conversations/conv123')
    expect(res.status).toBe(204)
  })

  it('returns 404 when conversation not found', async () => {
    vi.mocked(firestoreService.getConversation).mockResolvedValueOnce(null)
    const res = await request(app).delete('/api/conversations/missing')
    expect(res.status).toBe(404)
  })
})

function replyStream(...chunks: StreamItem[]) {
  vi.mocked(mockAI.chatStream).mockImplementation(() =>
    (async function* () {
      for (const c of chunks) yield c
    })()
  )
}

function sseIds(text: string): number[] {
  return text
    .split('\n')
    .filter((l) => l.startsWith('id: '))
    .map((l) => Number(l.slice(4)))
}

describe('protocol v2 (GENUI_PROTOCOL_V2)', () => {
  it('answers v1 when the flag is off even if the client asks for protocol 2', async () => {
    replyStream('Hello')
    const res = await request(app)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    const events = parseSSE(res.text)
    expect(events).toContainEqual({ type: 'chunk', text: 'Hello' })
    expect(events[events.length - 1]).toEqual({ type: 'done' })
    expect(sseIds(res.text)).toEqual([])
    expect(firestoreService.addAssistantMessage).not.toHaveBeenCalled()
  })

  it('answers v1 when the flag is on but the client does not ask for protocol 2', async () => {
    replyStream('Hello')
    const res = await request(appV2).post('/api/conversations').send({ message: 'Hi' }).buffer(true)
    expect(parseSSE(res.text)).toContainEqual({ type: 'chunk', text: 'Hello' })
  })

  it('streams meta, message.start, text part events and message.end for a new conversation', async () => {
    replyStream('Hello', ' world', { type: 'suggestions', items: ['Next'] })
    const res = await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    const events = parseSSE(res.text).filter((e) => e.type !== 'progress')
    expect(events).toEqual([
      { type: 'meta', v: 2, conversationId: 'conv123', title: 'Mock Title' },
      { type: 'message.start', messageId: 'm1' },
      { type: 'part.start', index: 0, part: { id: 'p0', index: 0, type: 'text', text: '' } },
      { type: 'part.delta', index: 0, delta: { text: 'Hello' } },
      { type: 'part.delta', index: 0, delta: { text: ' world' } },
      {
        type: 'part.end',
        index: 0,
        part: { id: 'p0', index: 0, type: 'text', text: 'Hello world' },
      },
      { type: 'suggestions', items: ['Next'] },
      { type: 'message.end', status: 'complete' },
    ])
  })

  it('numbers every v2 event with an increasing id line', async () => {
    replyStream('Hello')
    const res = await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    const ids = sseIds(res.text)
    expect(ids.length).toBe(parseSSE(res.text).length)
    expect(ids).toEqual(ids.map((_, i) => i + 1))
  })

  it('keeps sending progress events on v2 streams', async () => {
    replyStream('Hello')
    const res = await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    expect(parseSSE(res.text)).toContainEqual({
      type: 'progress',
      message: 'Analyzing your message...',
    })
  })

  it('persists one schemaVersion 2 assistant message with parts and suggestions', async () => {
    replyStream('Hello', ' world', { type: 'suggestions', items: ['Next'] })
    await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledTimes(1)
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith('conv123', 'm1', {
      content: 'Hello world',
      parts: [{ id: 'p0', index: 0, type: 'text', text: 'Hello world' }],
      status: 'complete',
      suggestions: ['Next'],
      outputMode: 'tools',
    })
    expect(firestoreService.addMessage).not.toHaveBeenCalledWith(
      'conv123',
      'assistant',
      expect.anything(),
      expect.anything()
    )
    expect(firestoreService.updateConversationLastMessage).toHaveBeenCalledWith(
      'conv123',
      'Hello world'
    )
  })

  it('streams v2 for an existing conversation', async () => {
    replyStream('Again')
    const res = await request(appV2)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    const events = parseSSE(res.text)
    expect(events).toContainEqual({ type: 'message.start', messageId: 'm1' })
    expect(events[events.length - 1]).toEqual({ type: 'message.end', status: 'complete' })
  })

  it('passes an abort signal to the AI provider on v2 streams', async () => {
    replyStream('Hello')
    await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    const signal = vi.mocked(mockAI.chatStream).mock.calls[0][3]
    expect(signal).toBeInstanceOf(AbortSignal)
    expect(signal?.aborted).toBe(false)
  })

  it('aborts the turn and stores the shown text as interrupted when the client disconnects', async () => {
    let aborted: AbortSignal | undefined
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, _e, signal) => {
      aborted = signal
      return (async function* () {
        yield 'Partial'
        await new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve()))
      })()
    })
    const client = new AbortController()
    const res = await fetch(`${appV2}/api/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hi', protocol: 2 }),
      signal: client.signal,
    })
    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let seen = ''
    while (!seen.includes('"Partial"')) {
      const { value } = await reader.read()
      seen += decoder.decode(value)
    }
    client.abort()
    await vi.waitFor(() => expect(firestoreService.addAssistantMessage).toHaveBeenCalledTimes(1))
    expect(aborted?.aborted).toBe(true)
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith('conv123', 'm1', {
      content: 'Partial',
      parts: [{ id: 'p0', index: 0, type: 'text', text: 'Partial' }],
      status: 'interrupted',
      outputMode: 'tools',
    })
  })
})

describe('protocol v2 turn ordering', () => {
  const now = () => new Date().toISOString()

  it('stores the v2 user message with the id reserved for its reply', async () => {
    replyStream('Hello')
    await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    expect(firestoreService.addUserMessage).toHaveBeenCalledWith('conv123', 'Hi', 'm1', undefined)
    expect(firestoreService.addMessage).not.toHaveBeenCalled()
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith(
      'conv123',
      'm1',
      expect.anything()
    )
  })

  it('waits for a pending reply to be stored before reading history and writing the follow-up', async () => {
    const pendingUser = {
      id: 'u0',
      role: 'user' as const,
      content: 'First',
      createdAt: now(),
      replyId: 'm0',
    }
    const stored = { id: 'm0', role: 'assistant' as const, content: 'Partial', createdAt: now() }
    vi.mocked(firestoreService.getMessages)
      .mockResolvedValueOnce([pendingUser])
      .mockResolvedValueOnce([pendingUser, stored])
    vi.mocked(firestoreService.watchLastMessage).mockImplementationOnce((_id, onChange) => {
      setImmediate(() => onChange(stored))
      return () => {}
    })
    replyStream('Answer')
    await request(appV2Fast)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Second', protocol: 2 })
      .buffer(true)
    expect(firestoreService.getMessages).toHaveBeenCalledTimes(2)
    expect(vi.mocked(mockAI.chatStream).mock.calls[0][0]).toEqual([
      { role: 'user', content: 'First' },
      { role: 'assistant', content: 'Partial' },
    ])
    const lastRead = vi.mocked(firestoreService.getMessages).mock.invocationCallOrder[1]
    const userWrite = vi.mocked(firestoreService.addUserMessage).mock.invocationCallOrder[0]
    expect(userWrite).toBeGreaterThan(lastRead)
  })

  it('stops waiting for a pending reply after the timeout', async () => {
    const pendingUser = {
      id: 'u0',
      role: 'user' as const,
      content: 'First',
      createdAt: now(),
      replyId: 'm0',
    }
    vi.mocked(firestoreService.getMessages).mockResolvedValue([pendingUser])
    const stopWatching = vi.fn()
    vi.mocked(firestoreService.watchLastMessage).mockReturnValueOnce(stopWatching)
    replyStream('Answer')
    const res = await request(appV2Fast)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Second', protocol: 2 })
      .buffer(true)
    expect(res.status).toBe(200)
    expect(stopWatching).toHaveBeenCalled()
    expect(firestoreService.getMessages).toHaveBeenCalledTimes(2)
    expect(mockAI.chatStream).toHaveBeenCalled()
  })

  it('does not wait for a pending reply older than two minutes', async () => {
    const old = new Date(Date.now() - 3 * 60_000).toISOString()
    vi.mocked(firestoreService.getMessages).mockResolvedValue([
      { id: 'u0', role: 'user', content: 'First', createdAt: old, replyId: 'm0' },
    ])
    replyStream('Answer')
    await request(appV2Fast)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Second', protocol: 2 })
      .buffer(true)
    expect(firestoreService.getMessages).toHaveBeenCalledTimes(1)
  })

  it('does not wait after a user message without a reply id', async () => {
    vi.mocked(firestoreService.getMessages).mockResolvedValue([
      { id: 'u0', role: 'user', content: 'First', createdAt: now() },
    ])
    replyStream('Answer')
    await request(appV2Fast)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Second', protocol: 2 })
      .buffer(true)
    expect(firestoreService.getMessages).toHaveBeenCalledTimes(1)
  })

  it('stores the shown text with status error when a v2 turn fails', async () => {
    const error = vi.spyOn(log, 'error').mockImplementation(() => {})
    vi.mocked(mockAI.chatStream).mockImplementation(() =>
      (async function* () {
        yield 'Partial'
        throw new Error('model down')
      })()
    )
    const res = await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith('conv123', 'm1', {
      content: 'Partial',
      parts: [{ id: 'p0', index: 0, type: 'text', text: 'Partial' }],
      status: 'error',
      outputMode: 'tools',
    })
    expect(parseSSE(res.text)).toContainEqual({ type: 'error', message: 'Internal server error' })
    expect(error).toHaveBeenCalledWith('conversations.turn_failed', { error: expect.any(Error) })
  })
})

describe('retrying a turn with a client message id', () => {
  const at = new Date().toISOString()
  const storedTurn = {
    id: 'cid-1',
    role: 'user' as const,
    content: 'Hi',
    createdAt: at,
    replyId: 'r1',
  }
  const reply = (status: 'complete' | 'interrupted') => ({
    id: 'r1',
    role: 'assistant' as const,
    content: '',
    createdAt: at,
    status,
  })

  it('stores a new turn under its client message id', async () => {
    replyStream('Hello')
    await request(appV2)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', protocol: 2, clientMessageId: 'cid-1' })
      .buffer(true)
    expect(firestoreService.addUserMessage).toHaveBeenCalledWith('conv123', 'Hi', 'm1', 'cid-1')
  })

  it('rejects an invalid client message id with 400', async () => {
    const res = await request(appV2)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', protocol: 2, clientMessageId: 'a/b' })
    expect(res.status).toBe(400)
    expect(firestoreService.addUserMessage).not.toHaveBeenCalled()
  })

  it('answers 409 without storing or running the model when the turn was answered', async () => {
    vi.mocked(firestoreService.getMessages).mockResolvedValue([storedTurn, reply('complete')])
    const res = await request(appV2)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', protocol: 2, clientMessageId: 'cid-1' })
    expect(res.status).toBe(409)
    expect(res.body).toEqual({ error: 'Message already sent', conversationId: 'conv123' })
    expect(firestoreService.addUserMessage).not.toHaveBeenCalled()
    expect(mockAI.chatStream).not.toHaveBeenCalled()
  })

  it('answers 409 without running the model when the stored turn was interrupted', async () => {
    vi.mocked(firestoreService.getMessages).mockResolvedValue([storedTurn, reply('interrupted')])
    const res = await request(appV2)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', protocol: 2, clientMessageId: 'cid-1' })
    expect(res.status).toBe(409)
    expect(res.body).toEqual({ error: 'Message already sent', conversationId: 'conv123' })
    expect(firestoreService.addUserMessage).not.toHaveBeenCalled()
    expect(mockAI.chatStream).not.toHaveBeenCalled()
    expect(firestoreService.addAssistantMessage).not.toHaveBeenCalled()
  })

  it('overlapping retries of an interrupted turn never write into its reply', async () => {
    vi.mocked(firestoreService.getMessages).mockResolvedValue([storedTurn, reply('interrupted')])
    const retry = () =>
      request(appV2)
        .post('/api/conversations/conv123/messages')
        .send({ message: 'Hi', protocol: 2, clientMessageId: 'cid-1' })
    const statuses = (await Promise.all([retry(), retry()])).map((res) => res.status)
    expect(statuses).toEqual([409, 409])
    expect(mockAI.chatStream).not.toHaveBeenCalled()
    expect(firestoreService.addAssistantMessage).not.toHaveBeenCalled()
  })

  it('reserves a new conversation under a provisional title from the message, then names it', async () => {
    replyStream('Hello')
    const message = 'How did rents in Tokyo and Osaka change since 2022?'
    await request(appV2)
      .post('/api/conversations')
      .send({ message, protocol: 2, clientMessageId: 'cid-1' })
      .buffer(true)
    expect(firestoreService.reserveConversation).toHaveBeenCalledWith(
      'u1',
      'cid-1',
      'tools',
      message.slice(0, 40)
    )
    const reserved = vi.mocked(firestoreService.reserveConversation).mock.invocationCallOrder[0]
    const named = vi.mocked(mockTitleGen.generateTitle).mock.invocationCallOrder[0]
    expect(reserved).toBeLessThan(named)
    expect(firestoreService.setConversationTitle).toHaveBeenCalledWith('conv123', 'Mock Title')
    expect(firestoreService.createConversation).not.toHaveBeenCalled()
    expect(firestoreService.addUserMessage).toHaveBeenCalledWith('conv123', message, 'm1', 'cid-1')
  })

  it('an overlapping request joins the conversation the first one reserved', async () => {
    vi.mocked(firestoreService.reserveConversation).mockResolvedValue({
      id: 'conv123',
      created: false,
      title: 'Hello world',
    })
    replyStream('Hello')
    const res = await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2, clientMessageId: 'cid-1' })
      .buffer(true)
    expect(parseSSE(res.text)[0]).toMatchObject({ conversationId: 'conv123', title: 'Hello world' })
    expect(mockTitleGen.generateTitle).not.toHaveBeenCalled()
    expect(firestoreService.createConversation).not.toHaveBeenCalled()
  })

  it('answers 409 when an overlapping request stored the same user turn first', async () => {
    vi.mocked(firestoreService.addUserMessage).mockRejectedValueOnce(
      Object.assign(new Error('exists'), { code: 6 })
    )
    const res = await request(appV2)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', protocol: 2, clientMessageId: 'cid-1' })
    expect(res.status).toBe(409)
    expect(res.body).toEqual({ error: 'Message already sent', conversationId: 'conv123' })
    expect(mockAI.chatStream).not.toHaveBeenCalled()
  })

  it('answers 409 for a new conversation the server already created and answered', async () => {
    vi.mocked(firestoreService.reserveConversation).mockResolvedValue({
      id: 'conv123',
      created: false,
      title: 'Hello world',
    })
    vi.mocked(firestoreService.getMessages).mockResolvedValue([storedTurn, reply('complete')])
    const res = await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2, clientMessageId: 'cid-1' })
    expect(res.status).toBe(409)
    expect(res.body).toEqual({ error: 'Message already sent', conversationId: 'conv123' })
    expect(firestoreService.createConversation).not.toHaveBeenCalled()
    expect(mockTitleGen.generateTitle).not.toHaveBeenCalled()
    expect(mockAI.chatStream).not.toHaveBeenCalled()
  })

  it('answers 409 for the first turn of a created conversation whose reply was interrupted', async () => {
    vi.mocked(firestoreService.reserveConversation).mockResolvedValue({
      id: 'conv123',
      created: false,
      title: 'Hello world',
    })
    vi.mocked(firestoreService.getMessages).mockResolvedValue([storedTurn, reply('interrupted')])
    const res = await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2, clientMessageId: 'cid-1' })
    expect(res.status).toBe(409)
    expect(res.body).toEqual({ error: 'Message already sent', conversationId: 'conv123' })
    expect(firestoreService.addUserMessage).not.toHaveBeenCalled()
    expect(mockAI.chatStream).not.toHaveBeenCalled()
  })
})

function connectionWatch() {
  const seen = { arrived: false, closed: false }
  const watch = (_req: Request, res: Response, next: NextFunction) => {
    seen.arrived = true
    res.on('close', () => {
      seen.closed = true
    })
    next()
  }
  return { seen, watch }
}

describe('protocol v2 early disconnect', () => {
  it('treats a client that disconnects during title generation as an interrupted turn', async () => {
    const { seen: connection, watch } = connectionWatch()
    const watchedApp = express()
    watchedApp.use(express.json())
    watchedApp.use(
      '/api/conversations',
      watch,
      mockAuth,
      createConversationsRouter(mockAI, mockTitleGen, { protocolV2: true })
    )
    const watched = await serve(watchedApp)
    let releaseTitle: (() => void) | undefined
    vi.mocked(mockTitleGen.generateTitle).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseTitle = () => resolve('Title')
        })
    )
    let seen: AbortSignal | undefined
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, _e, signal) => {
      seen = signal
      return (async function* () {
        if (!signal?.aborted) yield 'Full reply'
      })()
    })
    const client = new AbortController()
    const pending = fetch(`${watched}/api/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hi', protocol: 2 }),
      signal: client.signal,
    }).catch(() => undefined)
    await vi.waitFor(() => expect(mockTitleGen.generateTitle).toHaveBeenCalled())
    client.abort()
    await pending
    await vi.waitFor(() => expect(connection.closed).toBe(true))
    releaseTitle?.()
    await vi.waitFor(() => expect(firestoreService.addAssistantMessage).toHaveBeenCalledTimes(1))
    expect(seen?.aborted).toBe(true)
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith('conv123', 'm1', {
      content: '',
      parts: [],
      status: 'interrupted',
      outputMode: 'tools',
    })
  })
})

describe('protocol v2 disconnect before the handler runs', () => {
  it('treats a client that disconnects during authentication as an interrupted turn', async () => {
    let releaseAuth: (() => void) | undefined
    const authGate = new Promise<void>((resolve) => {
      releaseAuth = resolve
    })
    const { seen: connection, watch } = connectionWatch()
    const slowAuthApp = express()
    slowAuthApp.use(express.json())
    slowAuthApp.use(
      '/api/conversations',
      watch,
      async (req: Request, _res: Response, next: NextFunction) => {
        await authGate
        req.uid = 'u1'
        next()
      },
      createConversationsRouter(mockAI, mockTitleGen, { protocolV2: true })
    )
    let seen: AbortSignal | undefined
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, _e, signal) => {
      seen = signal
      return (async function* () {
        if (!signal?.aborted) yield 'Full reply'
      })()
    })
    const slowAuth = await serve(slowAuthApp)
    const client = new AbortController()
    const pending = fetch(`${slowAuth}/api/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hi', protocol: 2 }),
      signal: client.signal,
    }).catch(() => undefined)
    await vi.waitFor(() => expect(connection.arrived).toBe(true))
    client.abort()
    await pending
    await vi.waitFor(() => expect(connection.closed).toBe(true))
    releaseAuth?.()
    await vi.waitFor(() => expect(firestoreService.addAssistantMessage).toHaveBeenCalledTimes(1))
    expect(seen?.aborted).toBe(true)
  })
})

describe('model history', () => {
  it('leaves empty assistant messages out of the history sent to the model', async () => {
    const at = new Date(Date.now() - 5 * 60_000).toISOString()
    vi.mocked(firestoreService.getMessages).mockResolvedValue([
      { id: 'm1', role: 'user', content: 'First', createdAt: at },
      { id: 'm2', role: 'assistant', content: '', createdAt: at, status: 'interrupted', parts: [] },
      { id: 'm3', role: 'user', content: 'Second', createdAt: at },
      { id: 'm4', role: 'assistant', content: '  \n', createdAt: at, status: 'error', parts: [] },
      { id: 'm5', role: 'user', content: 'Third', createdAt: at },
      { id: 'm6', role: 'assistant', content: 'Real answer', createdAt: at },
    ])
    replyStream('Answer')
    await request(appV2)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Fourth', protocol: 2 })
      .buffer(true)
    expect(vi.mocked(mockAI.chatStream).mock.calls[0][0]).toEqual([
      { role: 'user', content: 'First' },
      { role: 'user', content: 'Second' },
      { role: 'user', content: 'Third' },
      { role: 'assistant', content: 'Real answer' },
    ])
  })
})

describe('notice and activity items without GENUI_ACTIVITY', () => {
  const truncated = '\n\n*Response truncated — output token limit reached.*'
  const activityStart: StreamItem = {
    type: 'activity',
    phase: 'start',
    id: 'c1',
    tool: 'get_hacker_news_briefing',
    label: 'Fetching Hacker News front page',
  }

  it('sends a notice as inline text in v1 and stores it in the content', async () => {
    replyStream(activityStart, 'Text', {
      type: 'notice',
      kind: 'truncated',
      text: 'Response truncated — output token limit reached.',
    })
    const res = await request(app).post('/api/conversations').send({ message: 'Hi' }).buffer(true)
    const events = parseSSE(res.text).filter((e) => e.type !== 'progress')
    expect(events).toEqual([
      { type: 'meta', conversationId: 'conv123', title: 'Mock Title' },
      { type: 'chunk', text: 'Text' },
      { type: 'chunk', text: truncated },
      { type: 'done' },
    ])
    expect(firestoreService.addMessage).toHaveBeenCalledWith(
      'conv123',
      'assistant',
      'Text' + truncated,
      undefined
    )
  })

  it('keeps a notice inside the text part in v2 and ignores activity items', async () => {
    replyStream(activityStart, 'Text', {
      type: 'notice',
      kind: 'truncated',
      text: 'Response truncated — output token limit reached.',
    })
    const res = await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    const events = parseSSE(res.text).filter((e) => e.type !== 'progress')
    expect(events.map((e) => e.type)).toEqual([
      'meta',
      'message.start',
      'part.start',
      'part.delta',
      'part.delta',
      'part.end',
      'message.end',
    ])
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith(
      'conv123',
      'm1',
      expect.objectContaining({ content: 'Text' + truncated })
    )
  })
})

describe('a ui_fallback notice with a text version, without GENUI_ACTIVITY', () => {
  const fallback: StreamItem = {
    type: 'notice',
    kind: 'ui_fallback',
    text: "Couldn't show this as UI, so here is a text version.",
    source: 'root = Card([[[ hidden',
    fallbackText: 'Ramen near Shibuya',
  }
  const inline =
    "\n\n*Couldn't show this as UI, so here is a text version.*\n\nRamen near Shibuya\n\n"

  it('streams and stores the notice followed by its text version in v1, never the source', async () => {
    replyStream('Here.', fallback)
    const res = await request(app).post('/api/conversations').send({ message: 'Hi' }).buffer(true)
    const events = parseSSE(res.text).filter((e) => e.type !== 'progress')
    expect(events).toEqual([
      { type: 'meta', conversationId: 'conv123', title: 'Mock Title' },
      { type: 'chunk', text: 'Here.' },
      { type: 'chunk', text: inline },
      { type: 'done' },
    ])
    expect(res.text).not.toContain('hidden')
    expect(firestoreService.addMessage).toHaveBeenCalledWith(
      'conv123',
      'assistant',
      'Here.' + inline,
      undefined
    )
  })

  it('keeps the notice and its text version in the v2 text part, never the source', async () => {
    replyStream('Here.', fallback)
    const res = await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    expect(res.text).not.toContain('hidden')
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith(
      'conv123',
      'm1',
      expect.objectContaining({
        content: 'Here.' + inline,
        parts: [{ id: 'p0', index: 0, type: 'text', text: 'Here.' + inline }],
      })
    )
  })
})

describe('activity and notice parts (GENUI_ACTIVITY)', () => {
  const start: StreamItem = {
    type: 'activity',
    phase: 'start',
    id: 'c1',
    tool: 'web_search',
    label: 'Searching the web',
  }
  const end: StreamItem = {
    type: 'activity',
    phase: 'end',
    id: 'c1',
    tool: 'web_search',
    label: 'Searched the web',
    status: 'done',
    durationMs: 900,
  }
  const activityDone = {
    id: 'p0',
    index: 0,
    type: 'activity',
    tool: 'web_search',
    label: 'Searched the web',
    status: 'done',
    durationMs: 900,
  }
  const notice = {
    id: 'p2',
    index: 2,
    type: 'notice',
    kind: 'truncated',
    text: 'Response truncated — output token limit reached.',
  }

  it('streams activity, text and notice parts in order', async () => {
    replyStream(start, end, 'Answer', {
      type: 'notice',
      kind: 'truncated',
      text: 'Response truncated — output token limit reached.',
    })
    const res = await request(appActivity)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    const events = parseSSE(res.text).filter((e) => e.type.startsWith('part.'))
    expect(events).toEqual([
      {
        type: 'part.start',
        index: 0,
        part: {
          ...activityDone,
          label: 'Searching the web',
          status: 'running',
          durationMs: undefined,
        },
      },
      { type: 'part.end', index: 0, part: activityDone },
      { type: 'part.start', index: 1, part: { id: 'p1', index: 1, type: 'text', text: '' } },
      { type: 'part.delta', index: 1, delta: { text: 'Answer' } },
      { type: 'part.end', index: 1, part: { id: 'p1', index: 1, type: 'text', text: 'Answer' } },
      { type: 'part.start', index: 2, part: notice },
      { type: 'part.end', index: 2, part: notice },
    ])
  })

  it('stores the activity and notice parts with text-only content', async () => {
    replyStream(start, end, 'Answer', {
      type: 'notice',
      kind: 'truncated',
      text: 'Response truncated — output token limit reached.',
    })
    await request(appActivity)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith('conv123', 'm1', {
      content: 'Answer',
      parts: [activityDone, { id: 'p1', index: 1, type: 'text', text: 'Answer' }, notice],
      status: 'complete',
      outputMode: 'tools',
    })
  })

  it('sends no progress events when activity parts are on', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, executeFn) =>
      (async function* () {
        await executeFn('get_hacker_news_briefing', {})
        yield 'Briefing'
      })()
    )
    const res = await request(appActivity)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    expect(parseSSE(res.text).filter((e) => e.type === 'progress')).toEqual([])
  })

  it('keeps tool progress events on v2 streams without the activity flag', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, executeFn) =>
      (async function* () {
        await executeFn('get_hacker_news_briefing', {})
        yield 'Briefing'
      })()
    )
    const res = await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    expect(parseSSE(res.text)).toContainEqual({
      type: 'progress',
      message: 'Fetching Hacker News front page...',
    })
  })

  it('uses v1 output when the activity flag is on but the client asks for v1', async () => {
    replyStream(start, end, 'Answer', {
      type: 'notice',
      kind: 'truncated',
      text: 'Response truncated — output token limit reached.',
    })
    const res = await request(appActivity)
      .post('/api/conversations')
      .send({ message: 'Hi' })
      .buffer(true)
    const types = parseSSE(res.text).map((e) => e.type)
    expect(types).not.toContain('part.start')
    expect(parseSSE(res.text)).toContainEqual({
      type: 'chunk',
      text: '\n\n*Response truncated — output token limit reached.*',
    })
  })
})

describe('activities of an unfinished turn', () => {
  const searching: StreamItem = {
    type: 'activity',
    phase: 'start',
    id: 's1',
    tool: 'web_search',
    label: 'Searching the web',
  }

  it('stores a running activity as error when the turn fails', async () => {
    vi.spyOn(log, 'error').mockImplementation(() => {})
    vi.mocked(mockAI.chatStream).mockImplementation(() =>
      (async function* () {
        yield searching
        throw new Error('model down')
      })()
    )
    await request(appActivity)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith(
      'conv123',
      'm1',
      expect.objectContaining({
        status: 'error',
        parts: [expect.objectContaining({ type: 'activity', status: 'error' })],
      })
    )
  })

  it('stores a running activity as error when the client disconnects', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, _e, signal) =>
      (async function* () {
        yield searching
        yield 'Partial'
        await new Promise<void>((resolve) => signal?.addEventListener('abort', () => resolve()))
      })()
    )
    const client = new AbortController()
    const res = await fetch(`${appActivity}/api/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hi', protocol: 2 }),
      signal: client.signal,
    })
    const reader = res.body!.getReader()
    const decoder = new TextDecoder()
    let seen = ''
    while (!seen.includes('"Partial"')) {
      const { value } = await reader.read()
      seen += decoder.decode(value)
    }
    client.abort()
    await vi.waitFor(() => expect(firestoreService.addAssistantMessage).toHaveBeenCalledTimes(1))
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith(
      'conv123',
      'm1',
      expect.objectContaining({
        status: 'interrupted',
        parts: [
          expect.objectContaining({ type: 'activity', status: 'error' }),
          expect.objectContaining({ type: 'text', text: 'Partial' }),
        ],
      })
    )
  })
})

describe('message.end reason from notices', () => {
  it.each([
    ['truncated', 'Response truncated — output token limit reached.', 'max_tokens'],
    ['step_limit', 'Stopped after 5 tool steps.', 'step_limit'],
    ['deadline', 'Stopped after 90 s.', 'deadline'],
  ] as const)('ends a v2 stream with a %s notice with its reason', async (kind, text, reason) => {
    replyStream('Text', { type: 'notice', kind, text })
    const res = await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    const events = parseSSE(res.text)
    expect(events[events.length - 1]).toEqual({ type: 'message.end', status: 'complete', reason })
  })

  it('shows a step limit notice as inline text when activity parts are off', async () => {
    replyStream('Text', {
      type: 'notice',
      kind: 'step_limit',
      text: 'Stopped after 5 tool steps.',
    })
    const res = await request(app).post('/api/conversations').send({ message: 'Hi' }).buffer(true)
    expect(parseSSE(res.text)).toContainEqual({
      type: 'chunk',
      text: '\n\n*Stopped after 5 tool steps.*',
    })
  })

  it('sends a step limit notice part when activity parts are on', async () => {
    replyStream('Text', {
      type: 'notice',
      kind: 'step_limit',
      text: 'Stopped after 5 tool steps.',
    })
    const res = await request(appActivity)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    expect(parseSSE(res.text)).toContainEqual({
      type: 'part.end',
      index: 1,
      part: {
        id: 'p1',
        index: 1,
        type: 'notice',
        kind: 'step_limit',
        text: 'Stopped after 5 tool steps.',
      },
    })
  })
})

describe('activities left running when a turn hits the deadline', () => {
  it('stores them as error', async () => {
    replyStream(
      {
        type: 'activity',
        phase: 'start',
        id: 's1',
        tool: 'web_search',
        label: 'Searching the web',
      },
      { type: 'notice', kind: 'deadline', text: 'Stopped after 90 s.' }
    )
    await request(appActivity)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith(
      'conv123',
      'm1',
      expect.objectContaining({
        parts: [
          expect.objectContaining({ type: 'activity', status: 'error' }),
          expect.objectContaining({ type: 'notice', kind: 'deadline' }),
        ],
      })
    )
  })
})

describe('reasoning and sources parts (GENUI_REASONING, GENUI_SOURCES)', () => {
  const sourcesItem: StreamItem = {
    type: 'sources',
    queries: ['tokyo rent'],
    sources: [{ title: 'example.com', url: 'https://example.com/a', domain: 'example.com' }],
    attribution: { provider: 'google', html: '<div>Search</div>' },
  }

  it('ignores reasoning and sources items when the flags are off', async () => {
    replyStream({ type: 'reasoning', text: 'Plan' }, 'Answer', sourcesItem)
    const res = await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    const partTypes = parseSSE(res.text)
      .filter((e) => e.type === 'part.start')
      .map((e) => (e.part as { type: string }).type)
    expect(partTypes).toEqual(['text'])
  })

  it('streams a reasoning part before the answer and stores its summary', async () => {
    replyStream(
      { type: 'reasoning', text: '**Plan** ' },
      { type: 'reasoning', text: 'it' },
      'Answer'
    )
    const res = await request(appReasoningSources)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    const events = parseSSE(res.text).filter((e) => e.type.startsWith('part.'))
    expect(events.slice(0, 4)).toEqual([
      {
        type: 'part.start',
        index: 0,
        part: { id: 'p0', index: 0, type: 'reasoning', summary: '' },
      },
      { type: 'part.delta', index: 0, delta: { text: '**Plan** ' } },
      { type: 'part.delta', index: 0, delta: { text: 'it' } },
      {
        type: 'part.end',
        index: 0,
        part: {
          id: 'p0',
          index: 0,
          type: 'reasoning',
          summary: '**Plan** it',
          durationMs: expect.any(Number),
        },
      },
    ])
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith(
      'conv123',
      'm1',
      expect.objectContaining({
        content: 'Answer',
        parts: [
          expect.objectContaining({ type: 'reasoning', summary: '**Plan** it' }),
          expect.objectContaining({ type: 'text', text: 'Answer' }),
        ],
      })
    )
  })

  it('streams sources with the Search Suggestions attribution but stores them without it', async () => {
    replyStream('Grounded answer', sourcesItem)
    const res = await request(appReasoningSources)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    const sourcesEnd = parseSSE(res.text).find(
      (e) => e.type === 'part.end' && (e.part as { type: string }).type === 'sources'
    )
    expect(sourcesEnd?.part).toEqual({
      id: 'p1',
      index: 1,
      type: 'sources',
      queries: ['tokyo rent'],
      sources: [{ title: 'example.com', url: 'https://example.com/a', domain: 'example.com' }],
      attribution: { provider: 'google', html: '<div>Search</div>' },
    })
    const stored = vi.mocked(firestoreService.addAssistantMessage).mock.calls[0][2]
    expect(stored.parts[1]).toEqual({
      id: 'p1',
      index: 1,
      type: 'sources',
      queries: ['tokyo rent'],
      sources: [{ title: 'example.com', url: 'https://example.com/a', domain: 'example.com' }],
    })
    expect(JSON.stringify(stored)).not.toContain('<div>Search</div>')
  })

  it('does not store the attribution when the turn fails either', async () => {
    vi.spyOn(log, 'error').mockImplementation(() => {})
    vi.mocked(mockAI.chatStream).mockImplementation(() =>
      (async function* () {
        yield 'Grounded'
        yield sourcesItem
        throw new Error('model down')
      })()
    )
    await request(appReasoningSources)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    const stored = vi.mocked(firestoreService.addAssistantMessage).mock.calls[0][2]
    expect(JSON.stringify(stored)).not.toContain('<div>Search</div>')
  })

  it('ignores reasoning and sources items for a v1 client even with the flags on', async () => {
    replyStream({ type: 'reasoning', text: 'Plan' }, 'Answer', sourcesItem)
    const res = await request(appReasoningSources)
      .post('/api/conversations')
      .send({ message: 'Hi' })
      .buffer(true)
    expect(parseSSE(res.text).filter((e) => e.type === 'chunk')).toEqual([
      { type: 'chunk', text: 'Answer' },
    ])
  })
})

describe('ui parts (GENUI_UI_COMPONENTS)', () => {
  const props = {
    title: 'Rent',
    columns: [
      { label: 'City', align: null, format: null },
      { label: 'Yen', align: null, format: 'currency' as const },
    ],
    rows: [{ cells: ['Tokyo', 152000] }],
    caption: null,
  }
  const uiItem: StreamItem = {
    type: 'ui',
    component: 'table',
    version: 1,
    props,
    fallbackText: '| City | Yen |',
  }

  it('streams and stores a ui part, keeping its fallback in content', async () => {
    replyStream('Here:', uiItem, 'Done.')
    const res = await request(appUi)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2, components: ['table'] })
      .buffer(true)
    const uiStart = parseSSE(res.text).find(
      (e) => e.type === 'part.start' && (e.part as { type: string }).type === 'ui'
    )
    expect(uiStart).toEqual({
      type: 'part.start',
      index: 1,
      part: {
        id: 'p1',
        index: 1,
        type: 'ui',
        component: 'table',
        version: 1,
        props,
        fallbackText: '| City | Yen |',
      },
    })
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith(
      'conv123',
      'm1',
      expect.objectContaining({
        content: 'Here:\n\n| City | Yen |\n\nDone.',
        parts: [
          expect.objectContaining({ type: 'text', text: 'Here:' }),
          expect.objectContaining({ type: 'ui', component: 'table', props }),
          expect.objectContaining({ type: 'text', text: 'Done.' }),
        ],
      })
    )
  })

  it('sends the fallback as text to a v2 client when ui parts are off', async () => {
    replyStream('Here:', uiItem)
    const res = await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    const partTypes = parseSSE(res.text)
      .filter((e) => e.type === 'part.start')
      .map((e) => (e.part as { type: string }).type)
    expect(partTypes).toEqual(['text'])
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith(
      'conv123',
      'm1',
      expect.objectContaining({ content: 'Here:\n\n| City | Yen |\n\n' })
    )
  })

  it('sends the fallback as text to a v2 client that did not declare table support', async () => {
    replyStream('Here:', uiItem)
    const res = await request(appUi)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2, components: ['bar_chart'] })
      .buffer(true)
    const partTypes = parseSSE(res.text)
      .filter((e) => e.type === 'part.start')
      .map((e) => (e.part as { type: string }).type)
    expect(partTypes).toEqual(['text'])
  })

  it('sends the fallback as a chunk to a v1 client', async () => {
    replyStream('Here:', uiItem)
    const res = await request(appUi).post('/api/conversations').send({ message: 'Hi' }).buffer(true)
    expect(parseSSE(res.text).filter((e) => e.type === 'chunk')).toEqual([
      { type: 'chunk', text: 'Here:' },
      { type: 'chunk', text: '\n\n| City | Yen |\n\n' },
    ])
  })

  it('replays earlier ui parts to the model as a stand-in plus the fallback table', async () => {
    const at = new Date(Date.now() - 5 * 60_000).toISOString()
    vi.mocked(firestoreService.getMessages).mockResolvedValue([
      { id: 'm1', role: 'user', content: 'Rents?', createdAt: at },
      {
        id: 'm2',
        role: 'assistant',
        content: 'Here:\n\n| City | Yen |\n\n',
        createdAt: at,
        status: 'complete',
        parts: [
          { id: 'p0', index: 0, type: 'text', text: 'Here:' },
          {
            id: 'p1',
            index: 1,
            type: 'ui',
            component: 'table',
            version: 1,
            props,
            fallbackText: '| City | Yen |',
          },
        ],
      },
    ])
    replyStream('Answer')
    await request(appUi)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'And Osaka?', protocol: 2, components: ['table'] })
      .buffer(true)
    expect(vi.mocked(mockAI.chatStream).mock.calls[0][0]).toEqual([
      { role: 'user', content: 'Rents?' },
      {
        role: 'assistant',
        content: 'Here:\n\n[table "Rent": columns City, Yen; 1 rows]\n| City | Yen |\n\n',
      },
    ])
  })
})

describe('GET /api/conversations/:id/messages with ui parts', () => {
  const uiPart = {
    id: 'p1',
    index: 1,
    type: 'ui' as const,
    component: 'table',
    version: 1,
    props: { title: null, columns: [], rows: [], caption: null },
    fallbackText: '| City | Yen |',
  }
  const chartPart = { ...uiPart, id: 'p2', index: 2, component: 'bar_chart', fallbackText: '| x |' }
  const stored = () => [
    {
      id: 'm2',
      role: 'assistant' as const,
      content: 'Here:\n\n| City | Yen |\n\n',
      createdAt: '2026-12-15T00:00:00.000Z',
      status: 'complete' as const,
      parts: [{ id: 'p0', index: 0, type: 'text' as const, text: 'Here:' }, uiPart, chartPart],
    },
  ]

  it('replaces ui parts with their fallback text, in place, for a client that declares no components', async () => {
    vi.mocked(firestoreService.getMessages).mockResolvedValueOnce(stored())
    const res = await request(app).get('/api/conversations/conv123/messages')
    expect(res.body[0].parts).toEqual([
      { id: 'p0', index: 0, type: 'text', text: 'Here:' },
      { id: 'p1', index: 1, type: 'text', text: '| City | Yen |' },
      { id: 'p2', index: 2, type: 'text', text: '| x |' },
    ])
  })

  it('keeps only the ui parts whose component the client declares', async () => {
    vi.mocked(firestoreService.getMessages).mockResolvedValueOnce(stored())
    const res = await request(app).get('/api/conversations/conv123/messages?components=table')
    expect(res.body[0].parts).toEqual([
      { id: 'p0', index: 0, type: 'text', text: 'Here:' },
      uiPart,
      { id: 'p2', index: 2, type: 'text', text: '| x |' },
    ])
  })

  it('accepts a comma-separated list of components', async () => {
    vi.mocked(firestoreService.getMessages).mockResolvedValueOnce(stored())
    const res = await request(app).get(
      '/api/conversations/conv123/messages?components=bar_chart,table'
    )
    expect(res.body[0].parts).toEqual([
      { id: 'p0', index: 0, type: 'text', text: 'Here:' },
      uiPart,
      chartPart,
    ])
  })
})

describe('assistant message that cannot be stored', () => {
  it('stores a degraded plain-text copy instead of losing the answer', async () => {
    vi.mocked(firestoreService.addAssistantMessage)
      .mockRejectedValueOnce(new Error('Document exceeds the maximum allowed size'))
      .mockResolvedValueOnce(undefined)
    replyStream('Here:', {
      type: 'ui',
      component: 'table',
      version: 1,
      props: { title: null, columns: [], rows: [], caption: null },
      fallbackText: '| big |',
    })
    const res = await request(appUi)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2, components: ['table'] })
      .buffer(true)
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledTimes(2)
    expect(vi.mocked(firestoreService.addAssistantMessage).mock.calls[1][2]).toEqual({
      content: 'Here:\n\nA table here was too large to save.\n\n',
      parts: [
        {
          id: 'p0',
          index: 0,
          type: 'text',
          text: 'Here:\n\nA table here was too large to save.\n\n',
        },
      ],
      status: 'complete',
      outputMode: 'tools',
    })
    expect(parseSSE(res.text).at(-1)).toEqual({ type: 'message.end', status: 'complete' })
  })
})

describe('chart ui parts and declared components', () => {
  const chartItem: StreamItem = {
    type: 'ui',
    component: 'bar_chart',
    version: 1,
    props: {
      kind: 'bar',
      title: 'Rent',
      x: { label: 'City', type: 'category', values: ['Tokyo', 'Osaka'] },
      series: [{ label: 'Rent', values: [152000, 98000] }],
      yLabel: null,
      unit: null,
      stacked: null,
    },
    fallbackText: '| City | Rent |',
  }

  async function partTypes(components: string[]): Promise<string[]> {
    replyStream('Here:', chartItem)
    const res = await request(appUi)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2, components })
      .buffer(true)
    return parseSSE(res.text)
      .filter((e) => e.type === 'part.start')
      .map((e) => (e.part as { type: string }).type)
  }

  it('streams a chart part to a client that declares bar_chart', async () => {
    expect(await partTypes(['table', 'bar_chart', 'line_chart'])).toEqual(['text', 'ui'])
  })

  it('sends the chart fallback as text to a client that only declares table', async () => {
    expect(await partTypes(['table'])).toEqual(['text'])
  })
})

describe('explicit turn cancel', () => {
  const stopWatching = vi.fn()
  let cancelTurn: () => void = () => {}

  beforeEach(() => {
    cancelTurn = () => {}
    vi.mocked(firestoreService.watchTurnCancel).mockImplementation((_c, _r, onCancel) => {
      cancelTurn = onCancel
      return stopWatching
    })
  })

  it('cancel returns 204 and records the cancel for the reply', async () => {
    const res = await request(appV2).post('/api/conversations/conv123/messages/m1/cancel')
    expect(res.status).toBe(204)
    expect(firestoreService.getConversation).toHaveBeenCalledWith('conv123', 'u1')
    expect(firestoreService.requestTurnCancel).toHaveBeenCalledWith('conv123', 'm1')
  })

  it("cancel of another user's conversation is 404", async () => {
    vi.mocked(firestoreService.getConversation).mockResolvedValueOnce(null)
    const res = await request(appV2).post('/api/conversations/conv123/messages/m1/cancel')
    expect(res.status).toBe(404)
    expect(firestoreService.requestTurnCancel).not.toHaveBeenCalled()
  })

  it("watches the cancel marker with this turn's reply id", async () => {
    replyStream('Hello')
    await request(appV2)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    expect(firestoreService.watchTurnCancel).toHaveBeenCalledWith(
      'conv123',
      'm1',
      expect.any(Function)
    )
    expect(stopWatching).toHaveBeenCalled()
  })

  it('does not watch for a cancel on v1 turns', async () => {
    replyStream('Hello')
    await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi' })
      .buffer(true)
    expect(firestoreService.watchTurnCancel).not.toHaveBeenCalled()
  })

  it('a cancel for this reply aborts the turn and stores the partial reply as interrupted, without the client disconnecting', async () => {
    let seen: AbortSignal | undefined
    vi.mocked(mockAI.chatStream).mockImplementation((_h, _m, _e, signal) => {
      seen = signal
      return (async function* () {
        yield 'Partial'
        cancelTurn()
        await new Promise<void>((resolve) => {
          if (signal?.aborted) resolve()
          signal?.addEventListener('abort', () => resolve())
        })
      })()
    })
    const res = await request(appV2)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    expect(seen?.aborted).toBe(true)
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith('conv123', 'm1', {
      content: 'Partial',
      parts: [{ id: 'p0', index: 0, type: 'text', text: 'Partial' }],
      status: 'interrupted',
      outputMode: 'tools',
    })
    const events = parseSSE(res.text)
    expect(events[events.length - 1]).toEqual({
      type: 'message.end',
      status: 'interrupted',
      reason: 'cancelled',
    })
    expect(stopWatching).toHaveBeenCalled()
  })

  it('releases the cancel watch when the turn fails', async () => {
    vi.mocked(mockAI.chatStream).mockImplementation(() =>
      (async function* () {
        yield 'Partial'
        throw new Error('model failed')
      })()
    )
    vi.spyOn(log, 'error').mockImplementation(() => {})
    await request(appV2)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', protocol: 2 })
      .buffer(true)
    expect(stopWatching).toHaveBeenCalled()
  })
})

describe('output modes (GENUI_OUTPUT_MODES)', () => {
  const appModesHandler = express()
  appModesHandler.use(express.json())
  appModesHandler.use(
    '/api/conversations',
    mockAuth,
    createConversationsRouter(mockAI, mockTitleGen, {
      protocolV2: true,
      outputModes: ['tools', 'openui'],
    })
  )

  let appModes: string

  beforeAll(async () => {
    appModes = await serve(appModesHandler)
  })

  const storedAt = { toDate: () => new Date('2024-01-01') }
  const conversationDoc = (
    fields: Pick<firestoreService.ConversationDoc, 'id'> & Partial<firestoreService.ConversationDoc>
  ): firestoreService.ConversationDoc => ({
    uid: 'u1',
    title: 'T',
    lastMessage: '',
    createdAt: storedAt,
    updatedAt: storedAt,
    ...fields,
  })

  const storedConversation = (outputMode?: OutputMode) =>
    vi
      .mocked(firestoreService.getConversation)
      .mockResolvedValueOnce(
        conversationDoc({ id: 'conv123', title: 'Hello world', ...(outputMode && { outputMode }) })
      )

  it('stores an enabled mode on a new conversation and passes it to the model turn', async () => {
    await request(appModes)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2, outputMode: 'openui' })
      .buffer(true)
    expect(firestoreService.createConversation).toHaveBeenCalledWith('u1', 'Mock Title', 'openui')
    expect(vi.mocked(mockAI.chatStream).mock.calls[0][4]).toEqual({
      outputMode: 'openui',
      requestedMode: 'openui',
    })
  })

  it('stamps the stored assistant message with the mode', async () => {
    await request(appModes)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2, outputMode: 'openui' })
      .buffer(true)
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith(
      'conv123',
      'm1',
      expect.objectContaining({ outputMode: 'openui' })
    )
  })

  it('uses tools when the router has no output modes configured', async () => {
    await request(appV2)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2, outputMode: 'openui' })
      .buffer(true)
    expect(firestoreService.createConversation).toHaveBeenCalledWith('u1', 'Mock Title', 'tools')
    expect(vi.mocked(mockAI.chatStream).mock.calls[0][4]).toEqual({
      outputMode: 'tools',
      requestedMode: 'openui',
    })
  })

  it('passes tools for a disabled mode and leaves a tools conversation unchanged', async () => {
    storedConversation()
    await request(appModes)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', protocol: 2, outputMode: 'a2ui' })
      .buffer(true)
    expect(vi.mocked(mockAI.chatStream).mock.calls[0][4]).toEqual({
      outputMode: 'tools',
      requestedMode: 'a2ui',
    })
    expect(firestoreService.setConversationOutputMode).not.toHaveBeenCalled()
  })

  it('stores a changed mode on an existing conversation', async () => {
    storedConversation()
    await request(appModes)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', protocol: 2, outputMode: 'openui' })
      .buffer(true)
    expect(firestoreService.setConversationOutputMode).toHaveBeenCalledWith('conv123', 'openui')
    expect(vi.mocked(mockAI.chatStream).mock.calls[0][4]).toEqual({
      outputMode: 'openui',
      requestedMode: 'openui',
    })
  })

  it('does not rewrite an unchanged mode', async () => {
    storedConversation('openui')
    await request(appModes)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', protocol: 2, outputMode: 'openui' })
      .buffer(true)
    expect(firestoreService.setConversationOutputMode).not.toHaveBeenCalled()
  })

  it('runs a legacy-protocol request as tools, since its reply is stored without a mode', async () => {
    await request(appModes)
      .post('/api/conversations')
      .send({ message: 'Hi', outputMode: 'openui' })
      .buffer(true)
    expect(firestoreService.createConversation).toHaveBeenCalledWith('u1', 'Mock Title', 'tools')
    expect(vi.mocked(mockAI.chatStream).mock.calls[0][4]).toEqual({
      outputMode: 'tools',
      requestedMode: 'openui',
    })
  })

  it('runs a legacy-protocol follow-up as tools and leaves the chat mode alone', async () => {
    storedConversation('openui')
    await request(appModes)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', outputMode: 'openui' })
      .buffer(true)
    expect(vi.mocked(mockAI.chatStream).mock.calls[0][4]).toEqual({
      outputMode: 'tools',
      requestedMode: 'openui',
    })
    expect(firestoreService.setConversationOutputMode).not.toHaveBeenCalled()
  })

  it('runs as tools when the server has protocol v2 off', async () => {
    const appModesV1 = express()
    appModesV1.use(express.json())
    appModesV1.use(
      '/api/conversations',
      mockAuth,
      createConversationsRouter(mockAI, mockTitleGen, {
        protocolV2: false,
        outputModes: ['tools', 'openui'],
      })
    )
    storedConversation()
    await request(await serve(appModesV1))
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', protocol: 2, outputMode: 'openui' })
      .buffer(true)
    expect(vi.mocked(mockAI.chatStream).mock.calls[0][4]).toEqual({
      outputMode: 'tools',
      requestedMode: 'openui',
    })
    expect(firestoreService.setConversationOutputMode).not.toHaveBeenCalled()
  })

  it('stores and runs the effective mode when the model cannot run the requested one', async () => {
    vi.mocked(mockAI.effectiveMode).mockReturnValueOnce('tools')
    await request(appModes)
      .post('/api/conversations')
      .send({ message: 'Hi', protocol: 2, outputMode: 'openui' })
      .buffer(true)
    expect(firestoreService.createConversation).toHaveBeenCalledWith('u1', 'Mock Title', 'openui')
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith(
      'conv123',
      'm1',
      expect.objectContaining({ outputMode: 'tools' })
    )
    expect(vi.mocked(mockAI.chatStream).mock.calls[0][4]).toEqual({
      outputMode: 'tools',
      requestedMode: 'openui',
    })
  })

  it('does not change a stored chat mode to the effective mode of a follow-up', async () => {
    storedConversation('openui')
    vi.mocked(mockAI.effectiveMode).mockReturnValueOnce('tools')
    await request(appModes)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', protocol: 2, outputMode: 'openui' })
      .buffer(true)
    expect(firestoreService.setConversationOutputMode).not.toHaveBeenCalled()
    expect(firestoreService.addAssistantMessage).toHaveBeenCalledWith(
      'conv123',
      expect.any(String),
      expect.objectContaining({ outputMode: 'tools' })
    )
  })

  it('lists conversations with their mode, resolving missing and disabled modes to tools', async () => {
    vi.mocked(firestoreService.listConversations).mockResolvedValueOnce([
      conversationDoc({ id: 'a', outputMode: 'openui' }),
      conversationDoc({ id: 'b' }),
      conversationDoc({ id: 'c', outputMode: 'a2ui' }),
    ])
    const res = await request(appModes).get('/api/conversations')
    expect(res.body.map((c: { outputMode: string }) => c.outputMode)).toEqual([
      'openui',
      'tools',
      'tools',
    ])
  })
})
