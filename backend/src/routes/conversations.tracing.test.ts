import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest'
import request from 'supertest'
import express from 'express'
import { localServers } from '../testing/serveLocally'
import type { Request, Response, NextFunction } from 'express'
import {
  NodeTracerProvider,
  SimpleSpanProcessor,
  InMemorySpanExporter,
} from '@opentelemetry/sdk-trace-node'
import type { OutputMode } from '../ui/outputMode'
import type { AIProvider, TitleGenerator, StreamItem } from '../providers/AIProvider'

const exporter = new InMemorySpanExporter()
const tracerProvider = new NodeTracerProvider({
  spanProcessors: [new SimpleSpanProcessor(exporter)],
})
tracerProvider.register()

vi.mock('../services/firestore', () => ({
  createConversation: vi.fn().mockResolvedValue('conv123'),
  getConversation: vi.fn().mockResolvedValue({
    id: 'conv123',
    uid: 'u1',
    title: 'Hello world',
    lastMessage: '',
    createdAt: null,
    updatedAt: null,
  }),
  listConversations: vi.fn().mockResolvedValue([]),
  addMessage: vi.fn().mockResolvedValue(undefined),
  getMessages: vi.fn().mockResolvedValue([]),
  updateConversationLastMessage: vi.fn().mockResolvedValue(undefined),
  deleteConversation: vi.fn().mockResolvedValue(undefined),
  saveEnglishMistake: vi.fn().mockResolvedValue(undefined),
  listEnglishMistakes: vi.fn().mockResolvedValue([]),
}))

vi.mock('../services/hnCache', () => ({
  getHNStories: vi.fn().mockResolvedValue([]),
}))

const mockFlush = vi.fn().mockResolvedValue(undefined)
vi.mock('../config/langfuse', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...(actual as object),
    flushLangfuse: () => mockFlush(),
  }
})

import { createConversationsRouter } from './conversations'

async function* defaultStream() {
  yield 'AI reply'
}

const mockAI: AIProvider = {
  effectiveMode: vi.fn((mode: OutputMode) => mode),
  chatStream: vi.fn().mockImplementation(() => defaultStream()),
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

function finishedSpan(name: string) {
  return exporter.getFinishedSpans().find((s) => s.name === name)
}

const { serve, closeAll } = localServers()
let app: string

beforeAll(async () => {
  app = await serve(appHandler)
})

afterAll(closeAll)

beforeEach(() => {
  vi.clearAllMocks()
  exporter.reset()
  vi.mocked(mockAI.chatStream).mockImplementation(() => defaultStream())
})

describe('conversations route tracing', () => {
  it('wraps the chat stream in a root span with trace input and output', async () => {
    const res = await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi' })
      .buffer(true)
    expect(res.status).toBe(200)

    const root = finishedSpan('chat')
    expect(root).toBeDefined()
    expect(JSON.parse(String(root!.attributes['langfuse.trace.input']))).toBe('Hi')
    expect(JSON.parse(String(root!.attributes['langfuse.trace.output']))).toBe('AI reply')
    expect(root!.attributes['langfuse.trace.metadata.conversationId']).toBe('conv123')
  })

  it('adds the output mode of the turn to the trace metadata', async () => {
    await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi', outputMode: 'openui' })
      .buffer(true)
    const root = finishedSpan('chat')
    expect(root!.attributes['langfuse.trace.metadata.outputMode']).toBe('tools')
    expect(root!.attributes['langfuse.trace.metadata.requestedMode']).toBe('openui')
  })

  it('flushes Langfuse after a chat request', async () => {
    await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi' })
      .buffer(true)
    expect(mockFlush).toHaveBeenCalled()
  })

  it('marks the root span as ERROR when the stream fails, and still flushes', async () => {
    const failingStream: AsyncIterable<StreamItem> = {
      [Symbol.asyncIterator]: () => ({
        next: () => Promise.reject(new Error('stream exploded')),
      }),
    }
    vi.mocked(mockAI.chatStream).mockImplementation(() => failingStream)
    const res = await request(app)
      .post('/api/conversations/conv123/messages')
      .send({ message: 'Hi' })
      .buffer(true)
    expect(res.text).toContain('error')

    const root = finishedSpan('chat')
    expect(root).toBeDefined()
    expect(root!.attributes['langfuse.observation.level']).toBe('ERROR')
    expect(mockFlush).toHaveBeenCalled()
  })
})
