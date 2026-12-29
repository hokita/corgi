import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('./firebase', () => ({
  auth: {
    currentUser: {
      getIdToken: vi.fn().mockResolvedValue('test-token'),
    },
  },
}))

import { api } from './api'
import { MessageAlreadySentError } from './messageAlreadySent'
import { BUILD_ID } from './buildId'

const mockFetch = vi.fn()
global.fetch = mockFetch

beforeEach(() => {
  vi.clearAllMocks()
})

function mockResponse(body: unknown, status = 200) {
  mockFetch.mockResolvedValue({
    ok: status < 400,
    status,
    json: () => Promise.resolve(body),
  })
}

function mockStreamResponse(events: object[]) {
  const encoder = new TextEncoder()
  const lines = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('')
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(lines))
      controller.close()
    },
  })
  mockFetch.mockResolvedValue({ ok: true, status: 200, body: stream })
}

describe('api.listConversations', () => {
  it('sends GET /api/conversations with Authorization header', async () => {
    mockResponse([{ id: 'c1', title: 'Test', lastMessage: 'hi', updatedAt: '' }])
    const result = await api.listConversations()
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/conversations'),
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
      })
    )
    expect(result).toHaveLength(1)
    expect(result[0].id).toBe('c1')
  })
})

describe('api.getMessages', () => {
  it('declares the components it can render when loading history', async () => {
    mockResponse([])
    await api.getMessages('c1')
    expect(mockFetch.mock.calls[0][0]).toMatch(
      /\/api\/conversations\/c1\/messages\?components=table,bar_chart,line_chart,flowchart,state_diagram,sequence_diagram,flashcards$/
    )
  })
})

describe('declaring OpenUI parts', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('declares openui only when the OpenUI library is on', async () => {
    vi.stubEnv('VITE_GENUI_OPENUI_LIBRARY', 'chat')
    mockResponse([])
    await api.getMessages('c1')
    expect(mockFetch.mock.calls[0][0]).toMatch(/components=table,.*,flashcards,openui$/)

    mockStreamResponse([{ type: 'done' }])
    mockFetch.mockClear()
    await api.sendMessage('c1', 'hi', 'openui', {
      onChunk: vi.fn(),
      onDone: vi.fn(),
      onError: vi.fn(),
    })
    const body = JSON.parse(mockFetch.mock.calls[0][1].body as string)
    expect(body.components).toContain('openui')
  })
})

describe('declaring A2UI parts', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('declares a2ui only when the A2UI catalog is on', async () => {
    mockResponse([])
    await api.getMessages('c1')
    expect(mockFetch.mock.calls[0][0]).not.toMatch(/a2ui/)

    vi.stubEnv('VITE_GENUI_A2UI_CATALOG', 'basic')
    mockFetch.mockClear()
    mockResponse([])
    await api.getMessages('c1')
    expect(mockFetch.mock.calls[0][0]).toMatch(/components=table,.*,flashcards,a2ui$/)

    mockStreamResponse([{ type: 'done' }])
    mockFetch.mockClear()
    await api.sendMessage('c1', 'hi', 'a2ui', {
      onChunk: vi.fn(),
      onDone: vi.fn(),
      onError: vi.fn(),
    })
    const body = JSON.parse(mockFetch.mock.calls[0][1].body as string)
    expect(body.components).toContain('a2ui')
  })
})

describe('api.createConversation', () => {
  it('calls onMeta, onChunk for each chunk, and onDone', async () => {
    mockStreamResponse([
      { type: 'meta', conversationId: 'c1', title: 'Hello' },
      { type: 'chunk', text: 'Hi ' },
      { type: 'chunk', text: 'there' },
      { type: 'done' },
    ])
    const onMeta = vi.fn()
    const onChunk = vi.fn()
    const onDone = vi.fn()
    const onError = vi.fn()
    await api.createConversation('Hello', 'tools', { onMeta, onChunk, onDone, onError })
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/conversations'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          message: 'Hello',
          protocol: 2,
          outputMode: 'tools',
          components: [
            'table',
            'bar_chart',
            'line_chart',
            'flowchart',
            'state_diagram',
            'sequence_diagram',
            'flashcards',
          ],
        }),
      })
    )
    expect(onMeta).toHaveBeenCalledWith({ conversationId: 'c1', title: 'Hello' })
    expect(onChunk).toHaveBeenNthCalledWith(1, 'Hi ')
    expect(onChunk).toHaveBeenNthCalledWith(2, 'there')
    expect(onDone).toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })
})

describe('api.sendAction', () => {
  it('posts the action without a message, with the mode and components', async () => {
    mockStreamResponse([{ type: 'done' }])
    const action = { source: 'a2ui' as const, name: 'Plan my trip', values: { pace: 'relaxed' } }
    await api.sendAction('c1', action, 'a2ui', {
      onChunk: vi.fn(),
      onDone: vi.fn(),
      onError: vi.fn(),
    })
    const [url, init] = mockFetch.mock.calls[0]
    expect(url).toContain('/api/conversations/c1/messages')
    const body = JSON.parse(init.body)
    expect(body).toMatchObject({ action, protocol: 2, outputMode: 'a2ui' })
    expect(body).not.toHaveProperty('message')
    expect(body.components).toEqual(expect.any(Array))
  })
})

describe('api.sendMessage', () => {
  it('calls onChunk for each chunk and onDone', async () => {
    mockStreamResponse([
      { type: 'chunk', text: 'Hello' },
      { type: 'chunk', text: ' world' },
      { type: 'done' },
    ])
    const onChunk = vi.fn()
    const onDone = vi.fn()
    const onError = vi.fn()
    await api.sendMessage('c1', 'Follow up', 'tools', { onChunk, onDone, onError })
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/conversations/c1/messages'),
      expect.objectContaining({ method: 'POST' })
    )
    expect(onChunk).toHaveBeenNthCalledWith(1, 'Hello')
    expect(onChunk).toHaveBeenNthCalledWith(2, ' world')
    expect(onDone).toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it('calls onError when error event received', async () => {
    mockStreamResponse([{ type: 'error', message: 'Internal server error' }])
    const onChunk = vi.fn()
    const onDone = vi.fn()
    const onError = vi.fn()
    await api.sendMessage('c1', 'Follow up', 'tools', { onChunk, onDone, onError })
    expect(onError).toHaveBeenCalledWith('Internal server error')
    expect(onDone).not.toHaveBeenCalled()
  })

  it('calls onError when the stream closes without a done or error event', async () => {
    mockStreamResponse([{ type: 'chunk', text: 'Hello' }])
    const onChunk = vi.fn()
    const onDone = vi.fn()
    const onError = vi.fn()
    await api.sendMessage('c1', 'Follow up', 'tools', { onChunk, onDone, onError })
    expect(onChunk).toHaveBeenCalledWith('Hello')
    expect(onDone).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith(expect.any(String))
  })

  it('ignores an event that misses its fields', async () => {
    mockStreamResponse([{ type: 'chunk' }, { type: 'chunk', text: 'Hi' }, { type: 'done' }])
    const onChunk = vi.fn()
    const onDone = vi.fn()
    await api.sendMessage('c1', 'hi', 'tools', { onChunk, onDone, onError: vi.fn() })
    expect(onChunk.mock.calls).toEqual([['Hi']])
    expect(onDone).toHaveBeenCalledOnce()
  })

  it('ignores a part event without a part', async () => {
    mockStreamResponse([{ type: 'part.start', index: 0 }, { type: 'done' }])
    const onPart = vi.fn()
    await api.sendMessage('c1', 'hi', 'tools', {
      onPart,
      onChunk: vi.fn(),
      onDone: vi.fn(),
      onError: vi.fn(),
    })
    expect(onPart).not.toHaveBeenCalled()
  })

  it('ignores a data line that is not JSON', async () => {
    const encoder = new TextEncoder()
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('data: {not json\n\ndata: {"type":"done"}\n\n'))
        controller.close()
      },
    })
    mockFetch.mockResolvedValue({ ok: true, status: 200, body: stream })
    const onDone = vi.fn()
    const onError = vi.fn()
    await api.sendMessage('c1', 'hi', 'tools', { onChunk: vi.fn(), onDone, onError })
    expect(onDone).toHaveBeenCalledOnce()
    expect(onError).not.toHaveBeenCalled()
  })

  it('rejects with a clear error when the response has no body', async () => {
    mockFetch.mockResolvedValue({ ok: true, status: 200, body: null })
    await expect(
      api.sendMessage('c1', 'hi', 'tools', { onChunk: vi.fn(), onDone: vi.fn(), onError: vi.fn() })
    ).rejects.toThrow('empty response body')
  })

  it('calls onAccepted once the server accepts the stream', async () => {
    mockStreamResponse([{ type: 'done' }])
    const onAccepted = vi.fn()
    await api.sendMessage('c1', 'hi', 'tools', {
      onAccepted,
      onChunk: vi.fn(),
      onDone: vi.fn(),
      onError: vi.fn(),
    })
    expect(onAccepted).toHaveBeenCalledOnce()
  })

  it('does not call onAccepted when the server rejects the request', async () => {
    mockResponse({ error: 'Internal server error' }, 500)
    const onAccepted = vi.fn()
    await expect(
      api.sendMessage('c1', 'hi', 'tools', {
        onAccepted,
        onChunk: vi.fn(),
        onDone: vi.fn(),
        onError: vi.fn(),
      })
    ).rejects.toThrow()
    expect(onAccepted).not.toHaveBeenCalled()
  })

  it('calls onProgress for each progress event', async () => {
    mockStreamResponse([
      { type: 'progress', message: 'Analyzing your message...' },
      { type: 'chunk', text: 'Hello' },
      { type: 'progress', message: 'Done' },
      { type: 'done' },
    ])
    const onProgress = vi.fn()
    const onChunk = vi.fn()
    const onDone = vi.fn()
    const onError = vi.fn()
    await api.sendMessage('c1', 'hi', 'tools', { onProgress, onChunk, onDone, onError })
    expect(onProgress).toHaveBeenNthCalledWith(1, 'Analyzing your message...')
    expect(onProgress).toHaveBeenNthCalledWith(2, 'Done')
  })
})

describe('api.deleteConversation', () => {
  it('sends DELETE /api/conversations/:id', async () => {
    mockFetch.mockResolvedValue({ ok: true, status: 204 })
    await api.deleteConversation('c1')
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/conversations/c1'),
      expect.objectContaining({ method: 'DELETE' })
    )
  })
})

describe('api.cancelTurn', () => {
  it('POSTs the cancel for the reply with the auth header', async () => {
    mockFetch.mockResolvedValue({ ok: true, status: 204 })
    await api.cancelTurn('c1', 'm1')
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/conversations\/c1\/messages\/m1\/cancel$/),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
      })
    )
  })
})

describe('protocol v2 streams', () => {
  function requestBody(): unknown {
    const init = mockFetch.mock.calls[0][1] as { body: string }
    return JSON.parse(init.body)
  }

  it('sends the chosen output mode', async () => {
    mockStreamResponse([{ type: 'done' }])
    await api.sendMessage('c1', 'hi', 'a2ui', {
      onChunk: vi.fn(),
      onDone: vi.fn(),
      onError: vi.fn(),
    })
    expect(requestBody()).toMatchObject({ outputMode: 'a2ui' })

    mockStreamResponse([{ type: 'done' }])
    mockFetch.mockClear()
    await api.createConversation('hello', 'openui', {
      onChunk: vi.fn(),
      onDone: vi.fn(),
      onError: vi.fn(),
    })
    expect(requestBody()).toMatchObject({ outputMode: 'openui' })
  })

  it('asks the server for protocol 2 and declares the components it can render', async () => {
    mockStreamResponse([{ type: 'done' }])
    await api.sendMessage('c1', 'hi', 'tools', {
      onChunk: vi.fn(),
      onDone: vi.fn(),
      onError: vi.fn(),
    })
    expect(requestBody()).toEqual({
      message: 'hi',
      protocol: 2,
      outputMode: 'tools',
      components: [
        'table',
        'bar_chart',
        'line_chart',
        'flowchart',
        'state_diagram',
        'sequence_diagram',
        'flashcards',
      ],
    })

    mockStreamResponse([{ type: 'done' }])
    mockFetch.mockClear()
    await api.createConversation('hello', 'tools', {
      onChunk: vi.fn(),
      onDone: vi.fn(),
      onError: vi.fn(),
    })
    expect(requestBody()).toEqual({
      message: 'hello',
      protocol: 2,
      outputMode: 'tools',
      components: [
        'table',
        'bar_chart',
        'line_chart',
        'flowchart',
        'state_diagram',
        'sequence_diagram',
        'flashcards',
      ],
    })
  })

  it('reports message.start, part events and message.end, then finishes', async () => {
    const start = { id: 'p0', index: 0, type: 'text', text: '' }
    const end = { id: 'p0', index: 0, type: 'text', text: 'Hi' }
    mockStreamResponse([
      { type: 'message.start', messageId: 'm1' },
      { type: 'part.start', index: 0, part: start },
      { type: 'part.delta', index: 0, delta: { text: 'Hi' } },
      { type: 'part.end', index: 0, part: end },
      { type: 'message.end', status: 'complete' },
    ])
    const onMessageStart = vi.fn()
    const onPart = vi.fn()
    const onMessageEnd = vi.fn()
    const onDone = vi.fn()
    const onError = vi.fn()
    await api.sendMessage('c1', 'hi', 'tools', {
      onChunk: vi.fn(),
      onMessageStart,
      onPart,
      onMessageEnd,
      onDone,
      onError,
    })
    expect(onMessageStart).toHaveBeenCalledWith('m1')
    expect(onPart.mock.calls.map((c) => c[0])).toEqual([
      { type: 'part.start', index: 0, part: start },
      { type: 'part.delta', index: 0, delta: { text: 'Hi' } },
      { type: 'part.end', index: 0, part: end },
    ])
    expect(onMessageEnd).toHaveBeenCalledWith({ status: 'complete' })
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(onError).not.toHaveBeenCalled()
  })

  it('ignores id lines between events', async () => {
    const encoder = new TextEncoder()
    const body = 'id: 1\ndata: {"type":"chunk","text":"A"}\n\nid: 2\ndata: {"type":"done"}\n\n'
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(body))
          controller.close()
        },
      }),
    })
    const onChunk = vi.fn()
    const onDone = vi.fn()
    await api.sendMessage('c1', 'hi', 'tools', { onChunk, onDone, onError: vi.fn() })
    expect(onChunk).toHaveBeenCalledWith('A')
    expect(onDone).toHaveBeenCalled()
  })

  it('passes the abort signal to fetch and ends quietly when aborted', async () => {
    const controller = new AbortController()
    mockFetch.mockImplementation((_url: string, init: { signal: AbortSignal }) => {
      expect(init.signal).toBe(controller.signal)
      controller.abort()
      return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'))
    })
    const onDone = vi.fn()
    const onError = vi.fn()
    await expect(
      api.sendMessage('c1', 'hi', 'tools', { onChunk: vi.fn(), onDone, onError }, controller.signal)
    ).resolves.toBeUndefined()
    expect(onError).not.toHaveBeenCalled()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('ends quietly when the stream is aborted mid-read', async () => {
    const controller = new AbortController()
    const encoder = new TextEncoder()
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      body: new ReadableStream({
        start(stream) {
          stream.enqueue(encoder.encode('data: {"type":"chunk","text":"Part"}\n\n'))
        },
        pull() {
          controller.abort()
          return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'))
        },
      }),
    })
    const onChunk = vi.fn()
    const onError = vi.fn()
    await api.sendMessage(
      'c1',
      'hi',
      'tools',
      { onChunk, onDone: vi.fn(), onError },
      controller.signal
    )
    expect(onChunk).toHaveBeenCalledWith('Part')
    expect(onError).not.toHaveBeenCalled()
  })
})

describe('X-Corgi-Build header', () => {
  it('sends the build id on JSON requests', async () => {
    mockResponse([])
    await api.listConversations()
    expect(mockFetch.mock.calls[0][1].headers).toMatchObject({ 'X-Corgi-Build': BUILD_ID })
  })

  it('sends the build id on stream requests', async () => {
    mockStreamResponse([{ type: 'done' }])
    await api.sendMessage('c1', 'hi', 'tools', {
      onChunk: () => {},
      onDone: () => {},
      onError: () => {},
    })
    expect(mockFetch.mock.calls[0][1].headers).toMatchObject({ 'X-Corgi-Build': BUILD_ID })
  })

  it('is a non-empty build id', () => {
    expect(BUILD_ID).toMatch(/\S/)
  })
})

describe('client message ids', () => {
  const callbacks = () => ({ onChunk: vi.fn(), onDone: vi.fn(), onError: vi.fn() })
  const sentBody = () => JSON.parse(mockFetch.mock.calls[0][1].body)

  it('sends the client message id with a new conversation', async () => {
    mockStreamResponse([{ type: 'done' }])
    await api.createConversation('Hello', 'tools', callbacks(), undefined, 'cid-1')
    expect(sentBody()).toMatchObject({ message: 'Hello', clientMessageId: 'cid-1' })
  })

  it('sends the client message id with a message', async () => {
    mockStreamResponse([{ type: 'done' }])
    await api.sendMessage('c1', 'hi', 'tools', callbacks(), undefined, 'cid-1')
    expect(sentBody()).toMatchObject({ message: 'hi', clientMessageId: 'cid-1' })
  })

  it('sends the client message id with an action', async () => {
    mockStreamResponse([{ type: 'done' }])
    const action = { source: 'a2ui' as const, name: 'Go', values: {} }
    await api.sendAction('c1', action, 'a2ui', callbacks(), undefined, 'cid-1')
    expect(sentBody()).toMatchObject({ action, clientMessageId: 'cid-1' })
  })

  it('reports a message the server already stored, with its conversation', async () => {
    mockResponse({ error: 'Message already sent', conversationId: 'c7' }, 409)
    const onAccepted = vi.fn()
    const sent = api.sendMessage(
      'c7',
      'hi',
      'tools',
      { ...callbacks(), onAccepted },
      undefined,
      'cid-1'
    )
    await expect(sent).rejects.toEqual(new MessageAlreadySentError('c7'))
    await expect(sent).rejects.toHaveProperty('conversationId', 'c7')
    expect(onAccepted).not.toHaveBeenCalled()
  })

  it('treats a 409 without a conversation id as an ordinary failure', async () => {
    mockResponse({ error: 'Conflict' }, 409)
    const sent = api.sendMessage('c7', 'hi', 'tools', callbacks(), undefined, 'cid-1')
    await expect(sent).rejects.not.toBeInstanceOf(MessageAlreadySentError)
  })
})
