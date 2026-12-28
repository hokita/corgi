import { StrictMode } from 'react'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from 'firebase/auth'
import type { UpdateHandlers } from '../update/swClient'

const handlers: { current?: UpdateHandlers } = {}
const source = {
  start: vi.fn((h: UpdateHandlers) => {
    handlers.current = h
    return () => {}
  }),
  check: vi.fn(() => Promise.resolve()),
  activate: vi.fn(() => true),
}

vi.mock('../update/swClient', () => ({ serviceWorkerUpdateSource: () => source }))
vi.mock('../api', () => ({
  api: {
    listConversations: vi.fn(() => Promise.resolve([])),
    getMessages: vi.fn(),
    createConversation: vi.fn(() => new Promise(() => {})),
    sendMessage: vi.fn(),
    deleteConversation: vi.fn(),
  },
}))
vi.mock('../components/ui/UiPartView', () => {
  throw new TypeError('Failed to fetch dynamically imported module')
})
vi.mock('../firebase', () => ({ auth: {} }))
vi.mock('firebase/auth', () => ({ signOut: vi.fn() }))

import ChatPage from './ChatPage'
import { api } from '../api'
import type { StreamCallbacks } from '../api'
import type { Message } from '../types'

const fakeUser = { displayName: 'User', photoURL: null, email: 't@example.com' } as unknown as User
const updateReady = () => act(() => handlers.current!.onUpdateReady())
const controllerChanged = () => act(() => handlers.current!.onControllerChange())

const swallowCaughtError = (event: ErrorEvent) => event.preventDefault()

beforeEach(() => {
  vi.clearAllMocks()
  window.addEventListener('error', swallowCaughtError)
  sessionStorage.clear()
  vi.stubGlobal('location', { reload: vi.fn() })
})

afterEach(() => {
  window.removeEventListener('error', swallowCaughtError)
  vi.unstubAllGlobals()
})

describe('ChatPage app updates', () => {
  it('restores the draft saved before a reload into the composer', () => {
    sessionStorage.setItem('corgi:draft', 'unsent thought')
    render(<ChatPage user={fakeUser} />)
    expect(screen.getByRole('textbox')).toHaveValue('unsent thought')
    expect(sessionStorage.getItem('corgi:draft')).toBeNull()
  })

  it('reloads silently when an update is ready right after start and the app is idle', () => {
    render(<ChatPage user={fakeUser} />)
    updateReady()
    expect(source.activate).toHaveBeenCalledOnce()
    expect(screen.queryByText('A new version of corgi is ready')).not.toBeInTheDocument()
  })

  it('shows the update bar above the composer while a reply streams, without reloading', async () => {
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(screen.getByRole('textbox')).toBeDisabled())
    updateReady()
    const bar = screen.getByText('A new version of corgi is ready')
    expect(bar.compareDocumentPosition(screen.getByRole('textbox'))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    expect(source.activate).not.toHaveBeenCalled()
    expect(window.location.reload).not.toHaveBeenCalled()
  })

  it('keeps a typed draft from a silent reload and stores it when Reload is pressed', () => {
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'half a thought' } })
    updateReady()
    expect(source.activate).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(source.activate).toHaveBeenCalledOnce()
    controllerChanged()
    expect(sessionStorage.getItem('corgi:draft')).toBe('half a thought')
  })

  it('the stale-chunk card reloads through the app update path, keeping the draft', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(api.listConversations).mockResolvedValue([
      { id: 'c1', title: 'Rents', lastMessage: '', updatedAt: '' },
    ])
    vi.mocked(api.getMessages).mockResolvedValue([
      { role: 'user', content: '/table', createdAt: '' },
      {
        role: 'assistant',
        content: 'Here are the rents.',
        createdAt: '',
        parts: [
          { id: 'p0', index: 0, type: 'text', text: 'Here are the rents.' },
          {
            id: 'p1',
            index: 1,
            type: 'ui',
            component: 'table',
            version: 1,
            props: {},
            fallbackText: 'Rents',
          },
        ],
      },
    ])
    render(<ChatPage user={fakeUser} />)
    fireEvent.click(await screen.findByText('Rents'))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'follow-up draft' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Reload to show it' }))
    expect(window.location.reload).toHaveBeenCalledOnce()
    expect(sessionStorage.getItem('corgi:draft')).toBe('follow-up draft')
  })

  it('reopens the conversation that was open before a reload', async () => {
    sessionStorage.setItem('corgi:open-conversation', 'c7')
    vi.mocked(api.getMessages).mockResolvedValue([
      { role: 'user', content: 'what was I reading', createdAt: '' },
      { role: 'assistant', content: 'this answer', createdAt: '' },
    ])
    render(<ChatPage user={fakeUser} />)
    expect(await screen.findByText('this answer')).toBeInTheDocument()
    expect(api.getMessages).toHaveBeenCalledWith('c7')
    expect(sessionStorage.getItem('corgi:open-conversation')).toBeNull()
  })

  it('Reload stores the open conversation', async () => {
    vi.mocked(api.listConversations).mockResolvedValue([
      { id: 'c1', title: 'Rents', lastMessage: '', updatedAt: '' },
    ])
    vi.mocked(api.getMessages).mockResolvedValue([
      { role: 'user', content: 'hi', createdAt: '' },
      { role: 'assistant', content: 'hello', createdAt: '' },
    ])
    render(<ChatPage user={fakeUser} />)
    fireEvent.click(await screen.findByText('Rents'))
    await screen.findByText('hello')
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'keep me' } })
    updateReady()
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    controllerChanged()
    expect(sessionStorage.getItem('corgi:open-conversation')).toBe('c1')
  })

  it('restores the draft under StrictMode and clears it after mount', () => {
    sessionStorage.setItem('corgi:draft', 'unsent thought')
    render(
      <StrictMode>
        <ChatPage user={fakeUser} />
      </StrictMode>
    )
    expect(screen.getByRole('textbox')).toHaveValue('unsent thought')
    expect(sessionStorage.getItem('corgi:draft')).toBeNull()
  })

  it('reopens the conversation once under StrictMode and clears it after mount', async () => {
    sessionStorage.setItem('corgi:open-conversation', 'c7')
    vi.mocked(api.getMessages).mockResolvedValue([
      { role: 'user', content: 'what was I reading', createdAt: '' },
      { role: 'assistant', content: 'this answer', createdAt: '' },
    ])
    render(
      <StrictMode>
        <ChatPage user={fakeUser} />
      </StrictMode>
    )
    expect(await screen.findByText('this answer')).toBeInTheDocument()
    expect(api.getMessages).toHaveBeenCalledTimes(1)
    expect(api.getMessages).toHaveBeenCalledWith('c7')
    expect(sessionStorage.getItem('corgi:open-conversation')).toBeNull()
  })

  it('typing during a silent activation keeps the page and shows the bar', () => {
    render(<ChatPage user={fakeUser} />)
    updateReady()
    expect(source.activate).toHaveBeenCalledOnce()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'started typing' } })
    controllerChanged()
    expect(window.location.reload).not.toHaveBeenCalled()
    expect(screen.getByText('A new version of corgi is ready')).toBeInTheDocument()
    expect(screen.getByRole('textbox')).toHaveValue('started typing')
  })

  it('sending during a silent activation keeps the page', async () => {
    render(<ChatPage user={fakeUser} />)
    updateReady()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'quick question' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(screen.getByRole('textbox')).toBeDisabled())
    controllerChanged()
    expect(window.location.reload).not.toHaveBeenCalled()
    expect(screen.getByText('A new version of corgi is ready')).toBeInTheDocument()
  })

  it('a message waiting for its conversation to load keeps the page from a silent reload', async () => {
    sessionStorage.setItem('corgi:open-conversation', 'c7')
    sessionStorage.setItem('corgi:draft', 'sent before history')
    vi.mocked(api.getMessages).mockReturnValue(new Promise<Message[]>(() => {}))
    render(<ChatPage user={fakeUser} />)
    await waitFor(() => expect(api.getMessages).toHaveBeenCalledWith('c7'))
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await screen.findByText('sent before history')

    updateReady()

    expect(source.activate).not.toHaveBeenCalled()
    expect(screen.getByText('A new version of corgi is ready')).toBeInTheDocument()
  })

  it('a Not sent message keeps the page from a silent reload', async () => {
    vi.mocked(api.createConversation).mockRejectedValueOnce(new Error('Network error'))
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await screen.findByRole('button', { name: 'Retry' })

    updateReady()

    expect(source.activate).not.toHaveBeenCalled()
    expect(screen.getByText('A new version of corgi is ready')).toBeInTheDocument()
  })

  it('an explicit Reload saves the latest text just before reloading', () => {
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'first' } })
    updateReady()
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'first and more' } })
    expect(window.location.reload).not.toHaveBeenCalled()
    controllerChanged()
    expect(window.location.reload).toHaveBeenCalledOnce()
    expect(sessionStorage.getItem('corgi:draft')).toBe('first and more')
  })

  it('a send before the restored history arrives waits for it, then shows history, message and reply', async () => {
    sessionStorage.setItem('corgi:open-conversation', 'c7')
    sessionStorage.setItem('corgi:draft', 'sent before history')
    let resolveHistory: (msgs: Message[]) => void = () => {}
    vi.mocked(api.getMessages).mockReturnValue(
      new Promise<Message[]>((resolve) => (resolveHistory = resolve))
    )
    const captured: { callbacks?: StreamCallbacks } = {}
    vi.mocked(api.sendMessage).mockImplementation((_id, _text, _mode, callbacks) => {
      captured.callbacks = callbacks
      return new Promise<void>(() => {})
    })
    render(<ChatPage user={fakeUser} />)
    await waitFor(() => expect(api.getMessages).toHaveBeenCalledWith('c7'))

    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(api.sendMessage).not.toHaveBeenCalled()
    await act(async () => {
      resolveHistory([
        { role: 'user', content: 'older question', createdAt: '' },
        { role: 'assistant', content: 'older answer', createdAt: '' },
      ])
    })
    await waitFor(() => expect(captured.callbacks).toBeDefined())
    expect(api.sendMessage).toHaveBeenCalledWith(
      'c7',
      'sent before history',
      'tools',
      expect.anything(),
      expect.anything(),
      expect.any(String)
    )
    act(() => captured.callbacks!.onChunk('the new reply'))

    expect(screen.getByText('older answer')).toBeInTheDocument()
    expect(screen.getByText('sent before history')).toBeInTheDocument()
    expect(screen.getByText('the new reply')).toBeInTheDocument()
  })
})
