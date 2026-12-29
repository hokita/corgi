import { describe, it, expect, vi, beforeEach } from 'vitest'
import { log } from '../log'

const { mockGet, mockQuery, mockDb, mockTimestampFromDate } = vi.hoisted(() => {
  const mockGet = vi.fn()
  const mockQuery = {
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    get: mockGet,
  }
  const mockDb = { collection: vi.fn().mockReturnValue(mockQuery) }
  const mockTimestampFromDate = vi.fn((d: Date) => ({ _date: d, _type: 'Timestamp' }))
  return { mockGet, mockQuery, mockDb, mockTimestampFromDate }
})

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: vi.fn(() => mockDb),
  Timestamp: {
    now: vi.fn(() => ({ toDate: () => new Date() })),
    fromDate: mockTimestampFromDate,
  },
}))

import {
  getConversation,
  listConversations,
  listEnglishMistakes,
  newMessageId,
  addAssistantMessage,
  addUserMessage,
  getMessages,
  requestTurnCancel,
  watchTurnCancel,
  watchLastMessage,
  createConversation,
  setConversationOutputMode,
  reserveConversation,
  setConversationTitle,
} from './firestore'

function makeDoc(id: string, category: string) {
  return {
    id,
    data: () => ({
      uid: 'u1',
      conversationId: 'conv1',
      originalText: 'original',
      correctedText: 'corrected',
      category,
      severity: 'medium',
      patternKey: 'some_pattern',
      type: 'mistake',
      createdAt: { toDate: () => new Date('2026-06-27T10:00:00Z') },
    }),
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockQuery.where.mockReturnThis()
  mockQuery.orderBy.mockReturnThis()
  mockQuery.limit.mockReturnThis()
})

describe('listEnglishMistakes', () => {
  it('queries by uid and returns formatted docs', async () => {
    mockGet.mockResolvedValueOnce({ docs: [makeDoc('m1', 'grammar')] })
    const result = await listEnglishMistakes('u1', {})
    expect(mockDb.collection).toHaveBeenCalledWith('english_mistakes')
    expect(mockQuery.where).toHaveBeenCalledWith('uid', '==', 'u1')
    expect(mockQuery.orderBy).toHaveBeenCalledWith('createdAt', 'desc')
    expect(mockQuery.limit).toHaveBeenCalledWith(50)
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual({
      id: 'm1',
      uid: 'u1',
      conversationId: 'conv1',
      originalText: 'original',
      correctedText: 'corrected',
      category: 'grammar',
      severity: 'medium',
      patternKey: 'some_pattern',
      type: 'mistake',
      createdAt: '2026-06-27T10:00:00.000Z',
    })
  })

  it('filters by startDate using a Timestamp', async () => {
    mockGet.mockResolvedValueOnce({ docs: [] })
    await listEnglishMistakes('u1', { startDate: '2026-06-27' })
    expect(mockTimestampFromDate).toHaveBeenCalledWith(new Date('2026-06-27'))
    expect(mockQuery.where).toHaveBeenCalledWith(
      'createdAt',
      '>=',
      expect.objectContaining({ _type: 'Timestamp' })
    )
  })

  it('filters by endDate using next-day exclusive Timestamp', async () => {
    mockGet.mockResolvedValueOnce({ docs: [] })
    await listEnglishMistakes('u1', { endDate: '2026-06-27' })
    const nextDay = new Date('2026-06-27')
    nextDay.setDate(nextDay.getDate() + 1)
    expect(mockTimestampFromDate).toHaveBeenCalledWith(nextDay)
    expect(mockQuery.where).toHaveBeenCalledWith(
      'createdAt',
      '<',
      expect.objectContaining({ _type: 'Timestamp' })
    )
  })

  it('filters by category in-memory', async () => {
    mockGet.mockResolvedValueOnce({
      docs: [makeDoc('m1', 'grammar'), makeDoc('m2', 'phrasing')],
    })
    const result = await listEnglishMistakes('u1', { category: 'grammar' })
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('m1')
    expect(mockQuery.where).not.toHaveBeenCalledWith(
      'category',
      expect.anything(),
      expect.anything()
    )
  })

  it('uses custom limit when provided', async () => {
    mockGet.mockResolvedValueOnce({ docs: [] })
    await listEnglishMistakes('u1', { limit: 10 })
    expect(mockQuery.limit).toHaveBeenCalledWith(10)
  })
})

function messagesCollection(overrides: Record<string, unknown>) {
  const messages = { orderBy: vi.fn().mockReturnThis(), ...overrides }
  const conversation = { collection: vi.fn(() => messages) }
  mockDb.collection.mockReturnValueOnce({ doc: vi.fn(() => conversation) })
  return messages
}

describe('newMessageId', () => {
  it('reserves an id in the conversation messages collection', () => {
    const messages = messagesCollection({ doc: vi.fn(() => ({ id: 'm42' })) })
    expect(newMessageId('conv1')).toBe('m42')
    expect(messages.doc).toHaveBeenCalledWith()
  })
})

describe('addAssistantMessage', () => {
  it('writes a schemaVersion 2 message with parts, status and content in one set', async () => {
    const set = vi.fn().mockResolvedValue(undefined)
    const messages = messagesCollection({ doc: vi.fn(() => ({ set })) })
    await addAssistantMessage('conv1', 'm42', {
      content: 'Hello',
      parts: [{ id: 'p0', index: 0, type: 'text', text: 'Hello' }],
      status: 'interrupted',
      suggestions: ['Next'],
    })
    expect(messages.doc).toHaveBeenCalledWith('m42')
    expect(set).toHaveBeenCalledTimes(1)
    expect(set.mock.calls[0][0]).toMatchObject({
      role: 'assistant',
      schemaVersion: 2,
      content: 'Hello',
      parts: [{ id: 'p0', index: 0, type: 'text', text: 'Hello' }],
      status: 'interrupted',
      suggestions: ['Next'],
    })
  })

  it('omits empty suggestions', async () => {
    const set = vi.fn().mockResolvedValue(undefined)
    messagesCollection({ doc: vi.fn(() => ({ set })) })
    await addAssistantMessage('conv1', 'm1', {
      content: '',
      parts: [],
      status: 'complete',
      suggestions: [],
    })
    expect(set.mock.calls[0][0]).not.toHaveProperty('suggestions')
  })
})

describe('getMessages', () => {
  function storedDoc(data: Record<string, unknown>) {
    return {
      data: () => ({ createdAt: { toDate: () => new Date('2026-12-14T00:00:00Z') }, ...data }),
    }
  }

  it('synthesises one text part for an assistant message without schemaVersion', async () => {
    messagesCollection({
      get: vi
        .fn()
        .mockResolvedValue({ docs: [storedDoc({ role: 'assistant', content: 'Old reply' })] }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.parts).toEqual([{ id: 'p0', index: 0, type: 'text', text: 'Old reply' }])
    expect(msg.status).toBeUndefined()
  })

  it('returns stored parts and status for schemaVersion 2', async () => {
    const parts = [{ id: 'p0', index: 0, type: 'text', text: 'New' }]
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          storedDoc({
            role: 'assistant',
            content: 'New',
            schemaVersion: 2,
            parts,
            status: 'interrupted',
          }),
        ],
      }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.parts).toEqual(parts)
    expect(msg.status).toBe('interrupted')
  })

  it('does not add parts to user messages', async () => {
    messagesCollection({
      get: vi.fn().mockResolvedValue({ docs: [storedDoc({ role: 'user', content: 'Hi' })] }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg).toEqual({ role: 'user', content: 'Hi', createdAt: '2026-12-14T00:00:00.000Z' })
  })

  it('synthesises a text part when stored parts are malformed', async () => {
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          storedDoc({ role: 'assistant', content: 'Text', schemaVersion: 2, parts: [{ bad: 1 }] }),
        ],
      }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.parts).toEqual([{ id: 'p0', index: 0, type: 'text', text: 'Text' }])
  })

  it('returns each message with its Firestore document id', async () => {
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          { id: 'm1', ...storedDoc({ role: 'user', content: 'Hi' }) },
          { id: 'm2', ...storedDoc({ role: 'assistant', content: 'Hello' }) },
        ],
      }),
    })
    const messages = await getMessages('conv1')
    expect(messages.map((m) => m.id)).toEqual(['m1', 'm2'])
  })

  it('skips a message without a createdAt timestamp, warns, and keeps the rest', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {})
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          { id: 'm1', ...storedDoc({ role: 'user', content: 'Hi' }) },
          { id: 'm2', data: () => ({ role: 'assistant', content: 'Broken' }) },
          { id: 'm3', ...storedDoc({ role: 'assistant', content: 'Hello' }) },
        ],
      }),
    })
    const messages = await getMessages('conv1')
    expect(messages.map((m) => m.id)).toEqual(['m1', 'm3'])
    expect(warn).toHaveBeenCalledWith('firestore.message.invalid', {
      conversationId: 'conv1',
      messageId: 'm2',
    })
    warn.mockRestore()
  })

  it('skips a message whose role is neither user nor assistant', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {})
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [{ id: 'm1', ...storedDoc({ role: 'system', content: 'Hidden' }) }],
      }),
    })
    expect(await getMessages('conv1')).toEqual([])
    warn.mockRestore()
  })

  it('skips a message whose content is not text', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {})
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [{ id: 'm1', ...storedDoc({ role: 'user', content: 42 }) }],
      }),
    })
    expect(await getMessages('conv1')).toEqual([])
    warn.mockRestore()
  })

  it('drops suggestions that are not all text', async () => {
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [storedDoc({ role: 'assistant', content: 'Hi', suggestions: ['Ask more', 3] })],
      }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.suggestions).toBeUndefined()
  })

  it('returns no parts for an empty legacy assistant message', async () => {
    messagesCollection({
      get: vi.fn().mockResolvedValue({ docs: [storedDoc({ role: 'assistant', content: '' })] }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.parts).toEqual([])
  })
})

describe('addUserMessage', () => {
  it('stores the user message with the id reserved for its reply', async () => {
    const add = vi.fn().mockResolvedValue(undefined)
    messagesCollection({ add })
    await addUserMessage('conv1', 'Hi', 'm7')
    expect(add.mock.calls[0][0]).toMatchObject({ role: 'user', content: 'Hi', replyId: 'm7' })
  })

  it('creates the user message under its client message id so a repeat cannot store it twice', async () => {
    const create = vi.fn().mockResolvedValue(undefined)
    const doc = vi.fn(() => ({ create }))
    messagesCollection({ doc })
    await addUserMessage('conv1', 'Hi', 'm7', 'cid-1')
    expect(doc).toHaveBeenCalledWith('cid-1')
    expect(create.mock.calls[0][0]).toMatchObject({ role: 'user', content: 'Hi', replyId: 'm7' })
  })
})

describe('reserveConversation', () => {
  function conversationRef(ref: Record<string, unknown>) {
    const doc = vi.fn(() => ref)
    mockDb.collection.mockReturnValueOnce({ doc })
    return doc
  }

  it('creates the conversation under an id derived from the user and the client message, already titled', async () => {
    const create = vi.fn().mockResolvedValue(undefined)
    const doc = conversationRef({ create })
    expect(await reserveConversation('u1', 'cid-1', 'tools', 'Rents in Tokyo')).toEqual({
      id: 'u1_cid-1',
      created: true,
      title: 'Rents in Tokyo',
    })
    expect(doc).toHaveBeenCalledWith('u1_cid-1')
    expect(create.mock.calls[0][0]).toMatchObject({
      uid: 'u1',
      title: 'Rents in Tokyo',
      outputMode: 'tools',
    })
  })

  it('returns the existing conversation when another request reserved it first', async () => {
    const create = vi.fn().mockRejectedValue(Object.assign(new Error('exists'), { code: 6 }))
    const get = vi
      .fn()
      .mockResolvedValue({ get: (field: string) => (field === 'title' ? 'Hi' : undefined) })
    conversationRef({ create, get })
    expect(await reserveConversation('u1', 'cid-1', 'tools', 'Provisional')).toEqual({
      id: 'u1_cid-1',
      created: false,
      title: 'Hi',
    })
  })

  it('passes on other errors', async () => {
    conversationRef({ create: vi.fn().mockRejectedValue(new Error('unavailable')) })
    await expect(reserveConversation('u1', 'cid-1', 'tools', 'Hi')).rejects.toThrow('unavailable')
  })
})

describe('setConversationTitle', () => {
  it('updates only the title', async () => {
    const update = vi.fn().mockResolvedValue(undefined)
    const doc = vi.fn(() => ({ update }))
    mockDb.collection.mockReturnValueOnce({ doc })
    await setConversationTitle('c9', 'Hello')
    expect(doc).toHaveBeenCalledWith('c9')
    expect(update).toHaveBeenCalledWith({ title: 'Hello' })
  })
})

describe('getMessages replyId', () => {
  it('returns the reply id of a user message', async () => {
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          {
            data: () => ({
              role: 'user',
              content: 'Hi',
              replyId: 'm7',
              createdAt: { toDate: () => new Date('2026-12-14T00:00:00Z') },
            }),
          },
        ],
      }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.replyId).toBe('m7')
  })
})

describe('getMessages with activity and notice parts', () => {
  it('returns stored activity and notice parts unchanged', async () => {
    const parts = [
      {
        id: 'p0',
        index: 0,
        type: 'activity',
        tool: 'web_search',
        label: 'Searched the web',
        status: 'done',
        durationMs: 1200,
      },
      { id: 'p1', index: 1, type: 'text', text: 'Answer' },
      {
        id: 'p2',
        index: 2,
        type: 'notice',
        kind: 'truncated',
        text: '⚠️ Response truncated — output token limit reached.',
      },
    ]
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          {
            data: () => ({
              role: 'assistant',
              content: 'Answer',
              schemaVersion: 2,
              parts,
              status: 'complete',
              createdAt: { toDate: () => new Date('2026-12-14T00:00:00Z') },
            }),
          },
        ],
      }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.parts).toEqual(parts)
  })

  it('falls back to a text part when an activity part has an unknown status', async () => {
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          {
            data: () => ({
              role: 'assistant',
              content: 'Answer',
              schemaVersion: 2,
              parts: [
                { id: 'p0', index: 0, type: 'activity', tool: 'x', label: 'y', status: 'weird' },
              ],
              createdAt: { toDate: () => new Date('2026-12-14T00:00:00Z') },
            }),
          },
        ],
      }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.parts).toEqual([{ id: 'p0', index: 0, type: 'text', text: 'Answer' }])
  })
})

describe('getMessages with limit notices', () => {
  it('accepts a stored ui fallback notice part', async () => {
    const parts = [
      {
        id: 'p0',
        index: 0,
        type: 'notice',
        kind: 'ui_fallback',
        text: "Couldn't show this as a table (the OpenUI Lang block was invalid), so here it is as text.",
      },
      { id: 'p1', index: 1, type: 'text', text: '```\nroot\n```' },
    ]
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          {
            data: () => ({
              role: 'assistant',
              content: 'x',
              schemaVersion: 2,
              parts,
              createdAt: { toDate: () => new Date('2026-12-14T00:00:00Z') },
            }),
          },
        ],
      }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.parts).toEqual(parts)
  })

  it('keeps the hidden block source on a stored ui fallback notice', async () => {
    const parts = [
      {
        id: 'p0',
        index: 0,
        type: 'notice',
        kind: 'ui_fallback',
        text: "Couldn't show this as UI, so here is a text version.",
        source: 'root = Card([[[',
        fallbackText: 'Ramen near Shibuya',
      },
    ]
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          {
            data: () => ({
              role: 'assistant',
              content: 'x',
              schemaVersion: 2,
              parts,
              createdAt: { toDate: () => new Date('2026-12-14T00:00:00Z') },
            }),
          },
        ],
      }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.parts).toEqual(parts)
  })

  it.each([{ source: 7 }, { fallbackText: ['x'] }])(
    'falls back to text when a notice field is not a string: %j',
    async (field) => {
      messagesCollection({
        get: vi.fn().mockResolvedValue({
          docs: [
            {
              data: () => ({
                role: 'assistant',
                content: 'Answer',
                schemaVersion: 2,
                parts: [
                  { id: 'p0', index: 0, type: 'notice', kind: 'ui_fallback', text: 'n', ...field },
                ],
                createdAt: { toDate: () => new Date('2026-12-14T00:00:00Z') },
              }),
            },
          ],
        }),
      })
      const [msg] = await getMessages('conv1')
      expect(msg.parts).toEqual([{ id: 'p0', index: 0, type: 'text', text: 'Answer' }])
    }
  )

  it('falls back to text when a notice source is not a string', async () => {
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          {
            data: () => ({
              role: 'assistant',
              content: 'Answer',
              schemaVersion: 2,
              parts: [
                { id: 'p0', index: 0, type: 'notice', kind: 'ui_fallback', text: 'n', source: 7 },
              ],
              createdAt: { toDate: () => new Date('2026-12-14T00:00:00Z') },
            }),
          },
        ],
      }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.parts).toEqual([{ id: 'p0', index: 0, type: 'text', text: 'Answer' }])
  })

  it('accepts stored step limit and deadline notice parts', async () => {
    const parts = [
      { id: 'p0', index: 0, type: 'text', text: 'A' },
      {
        id: 'p1',
        index: 1,
        type: 'notice',
        kind: 'step_limit',
        text: '⚠️ Stopped after 5 tool steps.',
      },
      { id: 'p2', index: 2, type: 'notice', kind: 'deadline', text: '⚠️ Stopped after 90 s.' },
    ]
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          {
            data: () => ({
              role: 'assistant',
              content: 'A',
              schemaVersion: 2,
              parts,
              createdAt: { toDate: () => new Date('2026-12-14T00:00:00Z') },
            }),
          },
        ],
      }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.parts).toEqual(parts)
  })
})

describe('getMessages with reasoning and sources parts', () => {
  it('returns stored reasoning and sources parts', async () => {
    const parts = [
      { id: 'p0', index: 0, type: 'reasoning', summary: '**Plan**', durationMs: 1200 },
      { id: 'p1', index: 1, type: 'text', text: 'Answer' },
      {
        id: 'p2',
        index: 2,
        type: 'sources',
        queries: ['q'],
        sources: [{ title: 'example.com', url: 'https://example.com/a', domain: 'example.com' }],
      },
    ]
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          {
            data: () => ({
              role: 'assistant',
              content: 'Answer',
              schemaVersion: 2,
              parts,
              createdAt: { toDate: () => new Date('2026-12-14T00:00:00Z') },
            }),
          },
        ],
      }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.parts).toEqual(parts)
  })

  it('falls back to a text part when a sources part is malformed', async () => {
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          {
            data: () => ({
              role: 'assistant',
              content: 'Answer',
              schemaVersion: 2,
              parts: [{ id: 'p0', index: 0, type: 'sources', sources: [{ title: 1 }] }],
              createdAt: { toDate: () => new Date('2026-12-14T00:00:00Z') },
            }),
          },
        ],
      }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.parts).toEqual([{ id: 'p0', index: 0, type: 'text', text: 'Answer' }])
  })
})

describe('getMessages with ui parts', () => {
  function storedWith(parts: unknown[]) {
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          {
            data: () => ({
              role: 'assistant',
              content: 'A',
              schemaVersion: 2,
              parts,
              createdAt: { toDate: () => new Date('2026-12-15T00:00:00Z') },
            }),
          },
        ],
      }),
    })
  }

  it('returns stored ui parts, including components this server does not know', async () => {
    const parts = [
      {
        id: 'p0',
        index: 0,
        type: 'ui',
        component: 'table',
        version: 1,
        props: { title: null, columns: [], rows: [], caption: null },
        fallbackText: '| a |',
      },
      {
        id: 'p1',
        index: 1,
        type: 'ui',
        component: 'line_chart',
        version: 2,
        props: { anything: true },
        fallbackText: '| b |',
      },
    ]
    storedWith(parts)
    const [msg] = await getMessages('conv1')
    expect(msg.parts).toEqual(parts)
  })

  it('falls back to a text part when a ui part has no fallback text', async () => {
    storedWith([{ id: 'p0', index: 0, type: 'ui', component: 'table', version: 1, props: {} }])
    const [msg] = await getMessages('conv1')
    expect(msg.parts).toEqual([{ id: 'p0', index: 0, type: 'text', text: 'A' }])
  })
})

function conversationDoc(overrides: Record<string, unknown>) {
  const doc = { ...overrides }
  mockDb.collection.mockReturnValueOnce({ doc: vi.fn(() => doc) })
  return doc
}

describe('requestTurnCancel', () => {
  it('records the cancelled reply id on the conversation without bumping updatedAt', async () => {
    const doc = conversationDoc({ update: vi.fn().mockResolvedValue(undefined) })
    await requestTurnCancel('c1', 'r1')
    expect(mockDb.collection).toHaveBeenCalledWith('conversations')
    expect(doc.update).toHaveBeenCalledWith({ cancelledReplyId: 'r1' })
  })
})

describe('watchTurnCancel', () => {
  function watch() {
    let next: (snap: { get: (field: string) => unknown }) => void = () => {}
    const unsubscribe = vi.fn()
    const onSnapshot = vi.fn((onNext: typeof next) => {
      next = onNext
      return unsubscribe
    })
    conversationDoc({ onSnapshot })
    const onCancel = vi.fn()
    const stop = watchTurnCancel('c1', 'r1', onCancel)
    const emit = (cancelledReplyId: unknown) =>
      next({ get: (field) => (field === 'cancelledReplyId' ? cancelledReplyId : undefined) })
    return { stop, emit, onCancel, unsubscribe }
  }

  it('calls onCancel once the conversation records this reply as cancelled', () => {
    const { emit, onCancel } = watch()
    emit(undefined)
    emit('other')
    expect(onCancel).not.toHaveBeenCalled()
    emit('r1')
    emit('r1')
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('returns a function that stops watching', () => {
    const { stop, unsubscribe } = watch()
    stop()
    expect(unsubscribe).toHaveBeenCalled()
  })
})

describe('watchLastMessage', () => {
  type Snapshot = { docs: { id: string; data: () => Record<string, unknown> }[] }

  function watch() {
    let next: (snap: Snapshot) => void = () => {}
    const unsubscribe = vi.fn()
    const query = {
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      onSnapshot: vi.fn((onNext: typeof next) => {
        next = onNext
        return unsubscribe
      }),
    }
    const collection = vi.fn(() => query)
    conversationDoc({ collection })
    const onChange = vi.fn()
    const stop = watchLastMessage('c1', onChange)
    return { stop, emit: (snap: Snapshot) => next(snap), onChange, unsubscribe, query, collection }
  }

  it('watches the newest message of the conversation', () => {
    const { query, collection } = watch()
    expect(collection).toHaveBeenCalledWith('messages')
    expect(query.orderBy).toHaveBeenCalledWith('createdAt', 'desc')
    expect(query.limit).toHaveBeenCalledWith(1)
  })

  it('passes the parsed newest message, or undefined when there is none', () => {
    const { emit, onChange } = watch()
    emit({
      docs: [
        {
          id: 'm2',
          data: () => ({
            role: 'assistant',
            content: 'Done',
            createdAt: { toDate: () => new Date('2026-12-29T00:00:00Z') },
          }),
        },
      ],
    })
    emit({ docs: [] })
    expect(onChange.mock.calls).toEqual([
      [
        {
          id: 'm2',
          role: 'assistant',
          content: 'Done',
          createdAt: '2026-12-29T00:00:00.000Z',
          parts: [{ id: 'p0', index: 0, type: 'text', text: 'Done' }],
        },
      ],
      [undefined],
    ])
  })

  it('returns a function that stops watching', () => {
    const { stop, unsubscribe } = watch()
    stop()
    expect(unsubscribe).toHaveBeenCalled()
  })
})

describe('output mode', () => {
  it('stores the output mode on a new conversation', async () => {
    const add = vi.fn().mockResolvedValue({ id: 'c9' })
    mockDb.collection.mockReturnValueOnce({ add })
    expect(await createConversation('u1', 'Title', 'openui')).toBe('c9')
    expect(add.mock.calls[0][0]).toMatchObject({ uid: 'u1', title: 'Title', outputMode: 'openui' })
  })

  it('updates only the output mode of a conversation', async () => {
    const update = vi.fn().mockResolvedValue(undefined)
    const doc = vi.fn(() => ({ update }))
    mockDb.collection.mockReturnValueOnce({ doc })
    await setConversationOutputMode('c9', 'a2ui')
    expect(doc).toHaveBeenCalledWith('c9')
    expect(update).toHaveBeenCalledWith({ outputMode: 'a2ui' })
  })

  it('stamps the output mode on an assistant message', async () => {
    const set = vi.fn().mockResolvedValue(undefined)
    messagesCollection({ doc: vi.fn(() => ({ set })) })
    await addAssistantMessage('conv1', 'm1', {
      content: '',
      parts: [],
      status: 'complete',
      outputMode: 'a2ui',
    })
    expect(set.mock.calls[0][0]).toMatchObject({ outputMode: 'a2ui' })
  })

  it('returns a known output mode of an assistant message', async () => {
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          {
            id: 'm1',
            data: () => ({
              role: 'assistant',
              content: 'x',
              outputMode: 'openui',
              createdAt: { toDate: () => new Date('2026-12-14T00:00:00Z') },
            }),
          },
        ],
      }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg.outputMode).toBe('openui')
  })

  it('drops an unknown output mode', async () => {
    messagesCollection({
      get: vi.fn().mockResolvedValue({
        docs: [
          {
            id: 'm1',
            data: () => ({
              role: 'assistant',
              content: 'x',
              outputMode: 'html',
              createdAt: { toDate: () => new Date('2026-12-14T00:00:00Z') },
            }),
          },
        ],
      }),
    })
    const [msg] = await getMessages('conv1')
    expect(msg).not.toHaveProperty('outputMode')
  })
})

describe('reading conversations', () => {
  const timestamp = { toDate: () => new Date('2026-12-29T00:00:00Z') }
  const stored = {
    uid: 'u1',
    title: 'Rents',
    lastMessage: 'Tokyo rose the most.',
    createdAt: timestamp,
    updatedAt: timestamp,
  }

  function conversationGet(doc: Record<string, unknown>) {
    mockDb.collection.mockReturnValueOnce({
      doc: vi.fn(() => ({ get: vi.fn().mockResolvedValue(doc) })),
    })
  }

  it('returns a stored conversation owned by the user', async () => {
    conversationGet({ id: 'c1', exists: true, data: () => stored })
    expect(await getConversation('c1', 'u1')).toEqual({ id: 'c1', ...stored })
  })

  it('returns null for a conversation document without timestamps', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {})
    conversationGet({ id: 'c1', exists: true, data: () => ({ uid: 'u1', title: 'Rents' }) })
    expect(await getConversation('c1', 'u1')).toBeNull()
    expect(warn).toHaveBeenCalledWith('firestore.conversation.invalid', { conversationId: 'c1' })
    warn.mockRestore()
  })

  it('reads a missing title or last message as empty text', async () => {
    conversationGet({
      id: 'c1',
      exists: true,
      data: () => ({ uid: 'u1', createdAt: timestamp, updatedAt: timestamp }),
    })
    expect(await getConversation('c1', 'u1')).toEqual({
      id: 'c1',
      uid: 'u1',
      title: '',
      lastMessage: '',
      createdAt: timestamp,
      updatedAt: timestamp,
    })
  })

  it('drops an unknown output mode from a stored conversation', async () => {
    conversationGet({ id: 'c1', exists: true, data: () => ({ ...stored, outputMode: 'html' }) })
    expect(await getConversation('c1', 'u1')).toEqual({ id: 'c1', ...stored })
  })

  it('lists conversations, skipping and warning about a malformed one', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {})
    mockGet.mockResolvedValueOnce({
      docs: [
        { id: 'c1', data: () => stored },
        { id: 'c2', data: () => ({ ...stored, updatedAt: 'yesterday' }) },
      ],
    })
    expect((await listConversations('u1')).map((c) => c.id)).toEqual(['c1'])
    expect(warn).toHaveBeenCalledWith('firestore.conversation.invalid', { conversationId: 'c2' })
    warn.mockRestore()
  })
})

describe('reading english mistakes', () => {
  it('skips and warns about a mistake document with an unknown type', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {})
    const broken = makeDoc('m2', 'grammar')
    mockGet.mockResolvedValueOnce({
      docs: [
        makeDoc('m1', 'grammar'),
        { id: 'm2', data: () => ({ ...broken.data(), type: 'typo' }) },
      ],
    })
    expect((await listEnglishMistakes('u1', {})).map((m) => m.id)).toEqual(['m1'])
    expect(warn).toHaveBeenCalledWith('firestore.english_mistake.invalid', { mistakeId: 'm2' })
    warn.mockRestore()
  })
})
