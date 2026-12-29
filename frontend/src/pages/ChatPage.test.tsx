import { render, screen, waitFor, fireEvent, act, within } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest'
import type { Account } from '../account'
import { log } from '../log'
import type { StreamCallbacks } from '../api'

vi.mock('../api', () => ({
  api: {
    listConversations: vi.fn(),
    getMessages: vi.fn(),
    createConversation: vi.fn(),
    sendMessage: vi.fn(),
    deleteConversation: vi.fn(),
    cancelTurn: vi.fn(),
  },
}))

vi.mock('../firebase', () => ({ auth: {} }))
vi.mock('firebase/auth', () => ({ signOut: vi.fn() }))

import { api } from '../api'
import { MessageAlreadySentError } from '../messageAlreadySent'
import ChatPage from './ChatPage'
import type { Conversation, Message } from '../types'

const mockApi = api as {
  listConversations: ReturnType<typeof vi.fn>
  getMessages: ReturnType<typeof vi.fn>
  createConversation: ReturnType<typeof vi.fn>
  sendMessage: ReturnType<typeof vi.fn>
  deleteConversation: ReturnType<typeof vi.fn>
  cancelTurn: ReturnType<typeof vi.fn>
}

const fakeUser: Account = {
  displayName: 'User',
  photoURL: null,
  email: 'test@example.com',
}

function sidebar() {
  return within(screen.getByRole('navigation', { name: 'Conversations' }))
}

beforeEach(() => {
  vi.clearAllMocks()
  mockApi.listConversations.mockResolvedValue([])
  mockApi.cancelTurn.mockResolvedValue(undefined)
})

describe('ChatPage title click', () => {
  it('renders the title as a button', async () => {
    render(<ChatPage user={fakeUser} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'corgi' })).toBeInTheDocument())
  })

  it('clicking the title triggers a page reload', async () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { reload })

    render(<ChatPage user={fakeUser} />)
    fireEvent.click(screen.getByRole('button', { name: 'corgi' }))

    expect(reload).toHaveBeenCalledOnce()

    vi.unstubAllGlobals()
  })
})

describe('ChatPage empty chat', () => {
  it('puts the composer between the heading and the starters', async () => {
    render(<ChatPage user={fakeUser} />)
    const heading = await screen.findByRole('heading', { level: 1, name: 'Start a conversation' })
    const composer = screen.getByRole('textbox')
    const starter = screen.getByRole('button', { name: /Morning Briefing/ })
    expect(
      heading.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    expect(
      composer.compareDocumentPosition(starter) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it('keeps the same composer when the first message is sent', async () => {
    mockApi.createConversation.mockImplementation(() => new Promise(() => {}))
    render(<ChatPage user={fakeUser} />)
    const composer = await screen.findByRole('textbox')
    fireEvent.change(composer, { target: { value: 'question' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(screen.getByRole('textbox')).toBeDisabled())
    expect(screen.queryByRole('heading', { name: 'Start a conversation' })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox')).toBe(composer)
  })
})

describe('ChatPage first message and the conversation list', () => {
  const rowsOf = (id: string) => sidebar().queryAllByTestId(`conversation-row-${id}`)

  it('keeps one titled row for the new chat when the list arrives after the stream named it', async () => {
    let resolveList: ((list: Conversation[]) => void) | undefined
    mockApi.listConversations.mockReturnValue(
      new Promise((resolve) => {
        resolveList = resolve
      })
    )
    mockApi.createConversation.mockImplementation(
      (_msg: string, _mode: string, callbacks: StreamCallbacks) => {
        callbacks.onAccepted?.()
        callbacks.onMeta?.({ conversationId: 'c1', title: 'Rents in Tokyo' })
        callbacks.onChunk('Answer')
        callbacks.onDone()
        return Promise.resolve()
      }
    )
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Rents in Tokyo?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await screen.findByText('Answer')

    await act(async () => {
      resolveList!([
        { id: 'c1', title: '', lastMessage: '', updatedAt: '' },
        { id: 'old', title: 'Older chat', lastMessage: '', updatedAt: '' },
      ])
    })

    expect(rowsOf('c1')).toHaveLength(1)
    expect(rowsOf('c1')[0]).toHaveTextContent('Rents in Tokyo')
    expect(rowsOf('old')).toHaveLength(1)
  })

  it('does not add a second row when the stream names a chat the list already holds', async () => {
    let callbacks: StreamCallbacks | undefined
    let resolveList: ((list: Conversation[]) => void) | undefined
    mockApi.listConversations.mockReturnValue(
      new Promise((resolve) => {
        resolveList = resolve
      })
    )
    mockApi.createConversation.mockImplementation(
      (_msg: string, _mode: string, cb: StreamCallbacks) => {
        callbacks = cb
        return new Promise(() => {})
      }
    )
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Rents in Tokyo?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(callbacks).toBeDefined())

    await act(async () => {
      resolveList!([{ id: 'c1', title: 'Rents in Tokyo?', lastMessage: '', updatedAt: '' }])
    })
    act(() => {
      callbacks!.onAccepted?.()
      callbacks!.onMeta?.({ conversationId: 'c1', title: 'Tokyo rents' })
    })

    expect(rowsOf('c1')).toHaveLength(1)
    expect(rowsOf('c1')[0]).toHaveTextContent('Tokyo rents')
  })
})

describe('ChatPage history list states', () => {
  it('shows loading rows, not the empty message, while the list is loading', async () => {
    mockApi.listConversations.mockReturnValue(new Promise(() => {}))
    render(<ChatPage user={fakeUser} />)
    expect(screen.getByRole('status', { name: 'Loading conversations' })).toBeInTheDocument()
    expect(screen.queryByText('No conversations yet')).not.toBeInTheDocument()
  })

  it('says the list failed and retries it from the drawer', async () => {
    mockApi.listConversations.mockRejectedValueOnce(new Error('Network error'))
    mockApi.listConversations.mockResolvedValueOnce([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
    ])
    render(<ChatPage user={fakeUser} />)
    await waitFor(() =>
      expect(screen.getByText("Couldn't load your conversations.")).toBeInTheDocument()
    )
    expect(screen.queryByText('No conversations yet')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.getByText('Chat 1')).toBeInTheDocument())
    expect(screen.queryByText("Couldn't load your conversations.")).not.toBeInTheDocument()
    expect(mockApi.listConversations).toHaveBeenCalledTimes(2)
  })

  it('shows the empty message only after an empty list loads', async () => {
    render(<ChatPage user={fakeUser} />)
    await waitFor(() => expect(screen.getByText('No conversations yet')).toBeInTheDocument())
    expect(screen.queryByRole('status', { name: 'Loading conversations' })).not.toBeInTheDocument()
  })
})

describe('ChatPage error toasts', () => {
  it('shows "Failed to load messages" when getMessages rejects', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
    ])
    mockApi.getMessages.mockRejectedValue(new Error('Network error'))
    render(<ChatPage user={fakeUser} />)
    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByText('Chat 1'))
    await waitFor(() => expect(screen.getByText('Failed to load messages')).toBeInTheDocument())
  })

  it('shows "Failed to delete conversation" when deleteConversation rejects', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
    ])
    mockApi.deleteConversation.mockRejectedValue(new Error('Network error'))
    render(<ChatPage user={fakeUser} />)
    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete conversation' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() =>
      expect(screen.getByText('Failed to delete conversation')).toBeInTheDocument()
    )
  })

  it('does not delete the conversation when the confirmation is cancelled', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
    ])
    render(<ChatPage user={fakeUser} />)
    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete conversation' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(mockApi.deleteConversation).not.toHaveBeenCalled()
    expect(screen.getByText('Chat 1')).toBeInTheDocument()
  })

  it('deletes the conversation only after the user confirms', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
    ])
    mockApi.deleteConversation.mockResolvedValue(undefined)
    render(<ChatPage user={fakeUser} />)
    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete conversation' }))
    expect(mockApi.deleteConversation).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByText('Chat 1')).not.toBeInTheDocument())
    expect(mockApi.deleteConversation).toHaveBeenCalledWith('c1')
  })

  it('keeps focus in the delete confirmation when a streaming reply finishes behind it', async () => {
    let capturedCallbacks: StreamCallbacks | undefined
    mockApi.createConversation.mockImplementation(
      (_msg: string, _mode: string, callbacks: StreamCallbacks) => {
        capturedCallbacks = callbacks
        return new Promise(() => {})
      }
    )
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
    ])
    render(<ChatPage user={fakeUser} />)

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'question' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(capturedCallbacks).toBeDefined())
    expect(screen.getByRole('textbox')).toBeDisabled()

    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete conversation' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this chat?' })
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()

    await act(async () => {
      capturedCallbacks!.onDone()
    })
    await waitFor(() => expect(screen.getByRole('textbox')).not.toBeDisabled())

    expect(dialog).toContainElement(document.activeElement as HTMLElement)
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(mockApi.deleteConversation).not.toHaveBeenCalled()
  })

  it('shows backend error message when stream emits an error event', async () => {
    mockApi.createConversation.mockImplementation(
      (_msg: string, _mode: string, callbacks: StreamCallbacks) => {
        callbacks.onError('Title generation failed')
        return Promise.resolve()
      }
    )
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(screen.getByText('Title generation failed')).toBeInTheDocument())
  })

  it('marks the message as not sent, without a toast, when the request fails', async () => {
    const failure = new Error('Network error')
    mockApi.createConversation.mockRejectedValue(failure)
    const logError = vi.spyOn(log, 'error').mockImplementation(() => {})
    onTestFinished(() => logError.mockRestore())
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Not sent'))
    expect(screen.getByTestId('message-balloon-user')).toHaveTextContent('hello')
    expect(screen.queryByText('Failed to send message')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox')).not.toBeDisabled()
    expect(logError).toHaveBeenCalledWith('chat.send_failed', { error: failure })
  })

  it('retries a message that was not sent', async () => {
    mockApi.createConversation.mockRejectedValueOnce(new Error('Network error'))
    mockApi.createConversation.mockImplementationOnce(
      (_msg: string, _mode: string, callbacks: StreamCallbacks) => {
        callbacks.onAccepted?.()
        callbacks.onMeta?.({ conversationId: 'c1', title: 'hello' })
        callbacks.onChunk('Hi there')
        callbacks.onDone()
        return Promise.resolve()
      }
    )
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.getByText('Hi there')).toBeInTheDocument())
    expect(mockApi.createConversation).toHaveBeenCalledTimes(2)
    expect(mockApi.createConversation.mock.calls[1][0]).toBe('hello')
    const [first, second] = mockApi.createConversation.mock.calls.map((call) => call[4])
    expect(first).toEqual(expect.any(String))
    expect(second).toBe(first)
    expect(screen.getAllByTestId('message-balloon-user')).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the stored conversation when the server already has the retried message', async () => {
    mockApi.createConversation.mockRejectedValueOnce(new Error('Network error'))
    mockApi.createConversation.mockRejectedValueOnce(new MessageAlreadySentError('c1'))
    mockApi.getMessages.mockImplementation(async () => [
      {
        id: mockApi.createConversation.mock.calls[0][4],
        role: 'user',
        content: 'hello',
        createdAt: '',
      },
      { id: 'r1', role: 'assistant', content: 'Stored answer', createdAt: '' },
    ])
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.getByText('Stored answer')).toBeInTheDocument())
    expect(mockApi.getMessages).toHaveBeenCalledWith('c1')
    expect(screen.getAllByTestId('message-balloon-user')).toHaveLength(1)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Failed to send message')).not.toBeInTheDocument()
  })

  it('keeps another unsent message and its Retry when a retry turns out to be stored', async () => {
    mockApi.createConversation.mockRejectedValueOnce(new Error('Network error'))
    mockApi.createConversation.mockRejectedValueOnce(new Error('Network error'))
    mockApi.createConversation.mockRejectedValueOnce(new MessageAlreadySentError('c1'))
    mockApi.getMessages.mockImplementation(async () => [
      {
        id: mockApi.createConversation.mock.calls[1][4],
        role: 'user',
        content: 'second',
        createdAt: '',
      },
      { id: 'r1', role: 'assistant', content: 'Stored answer', createdAt: '' },
    ])
    render(<ChatPage user={fakeUser} />)
    for (const text of ['first', 'second']) {
      fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })
      fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
      await waitFor(() => expect(screen.getByRole('textbox')).not.toBeDisabled())
    }
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(2)
    fireEvent.click(screen.getAllByRole('button', { name: 'Retry' })[1])
    await waitFor(() => expect(screen.getByText('Stored answer')).toBeInTheDocument())
    expect(screen.getByText('first')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1)
    expect(screen.getAllByTestId('message-balloon-user').map((b) => b.textContent)).toEqual([
      'second',
      'first',
    ])
  })

  it('retrying into an earlier conversation switches to it, so the next message continues it', async () => {
    const stream = (text: string, conversationId?: string) => (callbacks: StreamCallbacks) => {
      callbacks.onAccepted?.()
      if (conversationId) callbacks.onMeta?.({ conversationId, title: `Title ${conversationId}` })
      callbacks.onChunk(text)
      callbacks.onDone()
      return Promise.resolve()
    }
    const created =
      (conversationId: string, text: string) =>
      (_msg: string, _mode: string, callbacks: StreamCallbacks) =>
        stream(text, conversationId)(callbacks)
    const replied =
      (text: string) => (_id: string, _msg: string, _mode: string, callbacks: StreamCallbacks) =>
        stream(text)(callbacks)
    mockApi.createConversation.mockRejectedValueOnce(new Error('Network error'))
    mockApi.createConversation.mockImplementationOnce(created('c1', 'Answer to B'))
    mockApi.createConversation.mockImplementationOnce(created('c2', 'Answer to A'))
    mockApi.sendMessage.mockRejectedValueOnce(new Error('Network error'))
    mockApi.sendMessage.mockImplementationOnce(replied('Answer to F'))
    mockApi.sendMessage.mockImplementationOnce(replied('Answer to G'))
    mockApi.getMessages.mockResolvedValue([
      { id: 'b', role: 'user', content: 'B', createdAt: '' },
      { id: 'rb', role: 'assistant', content: 'Answer to B', createdAt: '', status: 'complete' },
    ])
    const send = async (text: string) => {
      fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })
      fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    }
    render(<ChatPage user={fakeUser} />)
    await send('A')
    await screen.findByRole('button', { name: 'Retry' })
    await send('B')
    await screen.findByText('Answer to B')
    await send('F')
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(2))
    fireEvent.click(screen.getAllByRole('button', { name: 'Retry' })[0])
    await screen.findByText('Answer to A')

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('Answer to F')
    expect(mockApi.sendMessage.mock.calls[1].slice(0, 2)).toEqual(['c1', 'F'])
    expect(screen.getAllByTestId('message-balloon-user').map((b) => b.textContent)).toEqual([
      'B',
      'F',
    ])
    await send('G')
    await screen.findByText('Answer to G')
    expect(mockApi.sendMessage.mock.calls[2].slice(0, 2)).toEqual(['c1', 'G'])
    expect(mockApi.createConversation).toHaveBeenCalledTimes(3)
  })

  it('when the earlier conversation fails to load, the retry waits and the view shows only that conversation', async () => {
    const stream = (text: string, conversationId?: string) => (callbacks: StreamCallbacks) => {
      callbacks.onAccepted?.()
      if (conversationId) callbacks.onMeta?.({ conversationId, title: `Title ${conversationId}` })
      callbacks.onChunk(text)
      callbacks.onDone()
      return Promise.resolve()
    }
    const created =
      (conversationId: string, text: string) =>
      (_msg: string, _mode: string, callbacks: StreamCallbacks) =>
        stream(text, conversationId)(callbacks)
    const replied =
      (text: string) => (_id: string, _msg: string, _mode: string, callbacks: StreamCallbacks) =>
        stream(text)(callbacks)
    mockApi.createConversation.mockRejectedValueOnce(new Error('Network error'))
    mockApi.createConversation.mockImplementationOnce(created('c1', 'Answer to B'))
    mockApi.createConversation.mockImplementationOnce(created('c2', 'Answer to A'))
    mockApi.sendMessage.mockRejectedValueOnce(new Error('Network error'))
    mockApi.sendMessage.mockImplementationOnce(replied('Answer to F'))
    mockApi.getMessages.mockResolvedValue([
      { id: 'b', role: 'user', content: 'B', createdAt: '' },
      { id: 'rb', role: 'assistant', content: 'Answer to B', createdAt: '', status: 'complete' },
    ])
    const send = async (text: string) => {
      fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })
      fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    }
    render(<ChatPage user={fakeUser} />)
    await send('A')
    await screen.findByRole('button', { name: 'Retry' })
    await send('B')
    await screen.findByText('Answer to B')
    await send('F')
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(2))
    fireEvent.click(screen.getAllByRole('button', { name: 'Retry' })[0])
    await screen.findByText('Answer to A')

    mockApi.getMessages.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('Failed to load messages')
    expect(screen.queryByText('Answer to A')).not.toBeInTheDocument()
    expect(mockApi.sendMessage).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('Answer to F')
    expect(mockApi.sendMessage.mock.calls[1].slice(0, 2)).toEqual(['c1', 'F'])
  })

  it('keeps another unsent message and its Retry when retrying into a new conversation', async () => {
    const reply =
      (conversationId: string, text: string) =>
      (_msg: string, _mode: string, callbacks: StreamCallbacks) => {
        callbacks.onAccepted?.()
        callbacks.onMeta?.({ conversationId, title: `Title ${conversationId}` })
        callbacks.onChunk(text)
        callbacks.onDone()
        return Promise.resolve()
      }
    mockApi.createConversation.mockRejectedValueOnce(new Error('Network error'))
    mockApi.createConversation.mockRejectedValueOnce(new Error('Network error'))
    mockApi.createConversation.mockImplementationOnce(reply('c1', 'Answer to C'))
    mockApi.createConversation.mockImplementationOnce(reply('c2', 'Answer to A'))
    render(<ChatPage user={fakeUser} />)
    for (const text of ['A', 'B']) {
      fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })
      fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
      await waitFor(() =>
        expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(text === 'A' ? 1 : 2)
      )
    }
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'C' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await screen.findByText('Answer to C')

    fireEvent.click(screen.getAllByRole('button', { name: 'Retry' })[0])
    await screen.findByText('Answer to A')
    expect(mockApi.createConversation.mock.calls[3][0]).toBe('A')
    expect(screen.getAllByTestId('message-balloon-user').map((b) => b.textContent)).toEqual([
      'B',
      'A',
    ])
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1)
  })

  it('retries an unsent first message as a new conversation after another message created one', async () => {
    const reply =
      (conversationId: string, text: string) =>
      (_msg: string, _mode: string, callbacks: StreamCallbacks) => {
        callbacks.onAccepted?.()
        callbacks.onMeta?.({ conversationId, title: `Title ${conversationId}` })
        callbacks.onChunk(text)
        callbacks.onDone()
        return Promise.resolve()
      }
    mockApi.createConversation.mockRejectedValueOnce(new Error('Network error'))
    mockApi.createConversation.mockImplementationOnce(reply('c1', 'Answer to second'))
    mockApi.createConversation.mockImplementationOnce(reply('c2', 'Answer to first'))
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'first' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await screen.findByRole('button', { name: 'Retry' })
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'second' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await screen.findByText('Answer to second')

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('Answer to first')
    expect(mockApi.sendMessage).not.toHaveBeenCalled()
    expect(mockApi.createConversation).toHaveBeenCalledTimes(3)
    expect(mockApi.createConversation.mock.calls[2][0]).toBe('first')
    expect(screen.getAllByTestId('message-balloon-user').map((b) => b.textContent)).toEqual([
      'first',
    ])
  })

  it('offers to ask again when the stored message never got a complete reply', async () => {
    mockApi.createConversation.mockRejectedValueOnce(new Error('Network error'))
    mockApi.createConversation.mockRejectedValueOnce(new MessageAlreadySentError('c1'))
    mockApi.getMessages.mockImplementation(async () => [
      {
        id: mockApi.createConversation.mock.calls[0][4],
        role: 'user',
        content: 'hello',
        createdAt: '',
      },
      { id: 'r1', role: 'assistant', content: '', createdAt: '', status: 'interrupted' },
    ])
    mockApi.sendMessage.mockImplementation(
      (_id: string, _msg: string, _mode: string, callbacks: StreamCallbacks) => {
        callbacks.onAccepted?.()
        callbacks.onChunk('Fresh answer')
        callbacks.onDone()
        return Promise.resolve()
      }
    )
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('The reply was interrupted')
    fireEvent.click(screen.getByRole('button', { name: 'Ask again' }))
    await screen.findByText('Fresh answer')
    expect(mockApi.sendMessage.mock.calls[0].slice(0, 2)).toEqual(['c1', 'hello'])
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('keeps the error toast when the server accepted the message but the reply failed', async () => {
    mockApi.createConversation.mockImplementation(
      (_msg: string, _mode: string, callbacks: StreamCallbacks) => {
        callbacks.onAccepted?.()
        callbacks.onError('Internal server error')
        return Promise.resolve()
      }
    )
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(screen.getByText('Internal server error')).toBeInTheDocument())
    expect(screen.queryByText('Not sent')).not.toBeInTheDocument()
  })
})

describe('ChatPage switching conversations while a message is streaming', () => {
  it('re-enables the message input after switching away from a still-streaming conversation', async () => {
    let capturedCallbacks: StreamCallbacks | undefined
    mockApi.createConversation.mockImplementation(
      (_msg: string, _mode: string, callbacks: StreamCallbacks) => {
        capturedCallbacks = callbacks
        return new Promise(() => {})
      }
    )
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
    ])
    mockApi.getMessages.mockResolvedValue([
      { id: 'assistant:existing-answer', role: 'assistant', content: 'existing answer' },
    ])

    render(<ChatPage user={fakeUser} />)

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'new question' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(capturedCallbacks).toBeDefined())
    expect(screen.getByRole('textbox')).toBeDisabled()

    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByText('Chat 1'))
    await waitFor(() => screen.getByText('existing answer'))

    expect(screen.getByRole('textbox')).not.toBeDisabled()
  })

  it('re-enables the message input after deleting the conversation that was streaming', async () => {
    let capturedCallbacks: StreamCallbacks | undefined
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
    ])
    mockApi.getMessages.mockResolvedValue([
      { id: 'assistant:existing-answer', role: 'assistant', content: 'existing answer' },
    ])
    mockApi.sendMessage.mockImplementation(
      (_id: string, _msg: string, _mode: string, callbacks: StreamCallbacks) => {
        capturedCallbacks = callbacks
        return new Promise(() => {})
      }
    )
    mockApi.deleteConversation.mockResolvedValue(undefined)

    render(<ChatPage user={fakeUser} />)

    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByText('Chat 1'))
    await waitFor(() => screen.getByText('existing answer'))

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'follow up' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(capturedCallbacks).toBeDefined())
    expect(screen.getByRole('textbox')).toBeDisabled()

    await waitFor(() => screen.getByRole('button', { name: 'Delete conversation' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete conversation' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.getByText('Start a conversation')).toBeInTheDocument())

    expect(screen.getByRole('textbox')).not.toBeDisabled()
  })

  it('does not leak chunks from an abandoned stream into the conversation switched to', async () => {
    let capturedCallbacks: StreamCallbacks | undefined
    mockApi.createConversation.mockImplementation(
      (_msg: string, _mode: string, callbacks: StreamCallbacks) => {
        capturedCallbacks = callbacks
        return new Promise(() => {})
      }
    )
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
    ])
    mockApi.getMessages.mockResolvedValue([
      { id: 'assistant:existing-answer', role: 'assistant', content: 'existing answer' },
    ])

    render(<ChatPage user={fakeUser} />)

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'new question' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(capturedCallbacks).toBeDefined())

    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByText('Chat 1'))
    await waitFor(() => screen.getByText('existing answer'))

    act(() => capturedCallbacks!.onChunk('leaked text'))

    expect(screen.queryByText(/leaked text/)).not.toBeInTheDocument()
  })

  it('shows the finished answer after switching back to a conversation that kept streaming in the background', async () => {
    let capturedCallbacks: StreamCallbacks | undefined
    let c1FetchCount = 0
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
      { id: 'c2', title: 'Chat 2', lastMessage: '', updatedAt: '' },
    ])
    mockApi.getMessages.mockImplementation((id: string) => {
      if (id === 'c1') {
        c1FetchCount += 1
        if (c1FetchCount < 3) {
          return Promise.resolve([{ id: 'user:question', role: 'user', content: 'question' }])
        }
        return Promise.resolve([
          { id: 'user:question', role: 'user', content: 'question' },
          { id: 'user:follow-up', role: 'user', content: 'follow up' },
          { id: 'assistant:the-final-answer', role: 'assistant', content: 'the final answer' },
        ])
      }
      return Promise.resolve([
        { id: 'assistant:chat-2-answer', role: 'assistant', content: 'chat 2 answer' },
      ])
    })
    mockApi.sendMessage.mockImplementation(
      (_id: string, _msg: string, _mode: string, callbacks: StreamCallbacks) => {
        capturedCallbacks = callbacks
        return new Promise(() => {})
      }
    )

    render(<ChatPage user={fakeUser} />)

    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByText('Chat 1'))
    await waitFor(() => screen.getByText('question'))

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'follow up' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(capturedCallbacks).toBeDefined())

    await waitFor(() => screen.getByText('Chat 2'))
    fireEvent.click(screen.getByText('Chat 2'))
    await waitFor(() => screen.getByText('chat 2 answer'))

    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByText('Chat 1'))
    await waitFor(() => screen.getByText('question'))
    expect(screen.queryByText('the final answer')).not.toBeInTheDocument()

    await act(async () => {
      capturedCallbacks!.onDone()
    })

    await waitFor(() => expect(screen.getByText('the final answer')).toBeInTheDocument())
  })

  it('does not let a delayed post-stream refetch overwrite a conversation switched to afterward', async () => {
    let capturedCallbacks: StreamCallbacks | undefined
    let c1FetchCount = 0
    let resolveRefetch: (msgs: unknown[]) => void
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
      { id: 'c2', title: 'Chat 2', lastMessage: '', updatedAt: '' },
      { id: 'c3', title: 'Chat 3', lastMessage: '', updatedAt: '' },
    ])
    mockApi.getMessages.mockImplementation((id: string) => {
      if (id === 'c1') {
        c1FetchCount += 1
        if (c1FetchCount < 3) {
          return Promise.resolve([{ id: 'user:question', role: 'user', content: 'question' }])
        }
        return new Promise((resolve) => {
          resolveRefetch = resolve
        })
      }
      if (id === 'c2')
        return Promise.resolve([
          { id: 'assistant:chat-2-answer', role: 'assistant', content: 'chat 2 answer' },
        ])
      return Promise.resolve([
        { id: 'assistant:chat-3-answer', role: 'assistant', content: 'chat 3 answer' },
      ])
    })
    mockApi.sendMessage.mockImplementation(
      (_id: string, _msg: string, _mode: string, callbacks: StreamCallbacks) => {
        capturedCallbacks = callbacks
        return new Promise(() => {})
      }
    )

    render(<ChatPage user={fakeUser} />)

    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByText('Chat 1'))
    await waitFor(() => screen.getByText('question'))

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'follow up' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(capturedCallbacks).toBeDefined())

    await waitFor(() => screen.getByText('Chat 2'))
    fireEvent.click(screen.getByText('Chat 2'))
    await waitFor(() => screen.getByText('chat 2 answer'))

    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByText('Chat 1'))
    await waitFor(() => screen.getByText('question'))

    await act(async () => {
      capturedCallbacks!.onDone()
    })

    await waitFor(() => screen.getByText('Chat 3'))
    fireEvent.click(screen.getByText('Chat 3'))
    await waitFor(() => screen.getByText('chat 3 answer'))

    await act(async () => {
      resolveRefetch([
        { id: 'user:question', role: 'user', content: 'question' },
        { id: 'user:follow-up', role: 'user', content: 'follow up' },
        { id: 'assistant:the-final-answer', role: 'assistant', content: 'the final answer' },
      ])
    })

    expect(screen.getByText('chat 3 answer')).toBeInTheDocument()
    expect(screen.queryByText('the final answer')).not.toBeInTheDocument()
  })

  it('does not let a delayed post-stream refetch overwrite a new message sent in the same conversation', async () => {
    const capturedCallbacks: StreamCallbacks[] = []
    let c1FetchCount = 0
    let resolveRefetch: (msgs: unknown[]) => void
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
      { id: 'c2', title: 'Chat 2', lastMessage: '', updatedAt: '' },
    ])
    mockApi.getMessages.mockImplementation((id: string) => {
      if (id === 'c1') {
        c1FetchCount += 1
        if (c1FetchCount < 3) {
          return Promise.resolve([{ id: 'user:question', role: 'user', content: 'question' }])
        }
        return new Promise((resolve) => {
          resolveRefetch = resolve
        })
      }
      return Promise.resolve([
        { id: 'assistant:chat-2-answer', role: 'assistant', content: 'chat 2 answer' },
      ])
    })
    mockApi.sendMessage.mockImplementation(
      (_id: string, _msg: string, _mode: string, callbacks: StreamCallbacks) => {
        capturedCallbacks.push(callbacks)
        return new Promise(() => {})
      }
    )

    render(<ChatPage user={fakeUser} />)

    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByText('Chat 1'))
    await waitFor(() => screen.getByText('question'))

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'follow up' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(capturedCallbacks).toHaveLength(1))

    await waitFor(() => screen.getByText('Chat 2'))
    fireEvent.click(screen.getByText('Chat 2'))
    await waitFor(() => screen.getByText('chat 2 answer'))

    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByText('Chat 1'))
    await waitFor(() => screen.getByText('question'))

    await act(async () => {
      capturedCallbacks[0].onDone()
    })

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'second follow up' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(capturedCallbacks).toHaveLength(2))
    await waitFor(() => screen.getByText('second follow up'))

    await act(async () => {
      resolveRefetch([
        { id: 'user:question', role: 'user', content: 'question' },
        { id: 'user:follow-up', role: 'user', content: 'follow up' },
        { id: 'assistant:the-final-answer', role: 'assistant', content: 'the final answer' },
      ])
    })

    expect(screen.getByText('second follow up')).toBeInTheDocument()
    act(() => capturedCallbacks[1].onChunk('reply to second'))
    await waitFor(() => expect(screen.getByText('reply to second')).toBeInTheDocument())
  })
})

describe('ChatPage compose button', () => {
  it('offers New chat in the sidebar and in the phone header', async () => {
    render(<ChatPage user={fakeUser} />)
    expect(sidebar().getByRole('button', { name: 'New chat' })).toBeInTheDocument()
    expect(
      within(screen.getByRole('banner')).getByRole('button', { name: 'New chat' })
    ).toHaveClass('lg:hidden')
  })

  it('clicking compose resets to the empty state', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
    ])
    mockApi.getMessages.mockResolvedValue([{ id: 'm1', role: 'user', content: 'hello' }])

    render(<ChatPage user={fakeUser} />)

    await waitFor(() => screen.getByText('Chat 1'))
    fireEvent.click(screen.getByText('Chat 1'))
    await waitFor(() => screen.getByText('hello'))

    fireEvent.click(sidebar().getByRole('button', { name: 'New chat' }))
    await waitFor(() => expect(screen.getByText('Start a conversation')).toBeInTheDocument())
  })
})

describe('ChatPage protocol v2 streams', () => {
  const textStart = { id: 'p0', index: 0, type: 'text' as const, text: '' }

  function captureCreate() {
    const captured: { callbacks?: StreamCallbacks; signal?: AbortSignal } = {}
    mockApi.createConversation.mockImplementation(
      (_msg: string, _mode: string, callbacks: StreamCallbacks, signal?: AbortSignal) => {
        captured.callbacks = callbacks
        captured.signal = signal
        return new Promise<void>((resolve) =>
          signal?.addEventListener('abort', () => resolve(), { once: true })
        )
      }
    )
    return captured
  }

  async function sendHello() {
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
  }

  it('renders streamed text parts as the answer', async () => {
    const captured = captureCreate()
    await sendHello()
    await waitFor(() => expect(captured.callbacks).toBeDefined())
    act(() => {
      captured.callbacks!.onMeta?.({ conversationId: 'c1', title: 'Hello' })
      captured.callbacks!.onMessageStart?.('m1')
      captured.callbacks!.onPart?.({ type: 'part.start', index: 0, part: textStart })
      captured.callbacks!.onPart?.({ type: 'part.delta', index: 0, delta: { text: 'Hi ' } })
      captured.callbacks!.onPart?.({ type: 'part.delta', index: 0, delta: { text: 'there' } })
    })
    expect(screen.getByText('Hi there')).toBeInTheDocument()
    act(() => {
      captured.callbacks!.onMessageEnd?.({ status: 'complete' })
      captured.callbacks!.onDone()
    })
    await waitFor(() => expect(screen.getByRole('textbox')).not.toBeDisabled())
    expect(screen.queryByRole('button', { name: 'Stop response' })).not.toBeInTheDocument()
  })

  it('keeps the sent and streaming messages mounted when the server message id arrives', async () => {
    const captured = captureCreate()
    await sendHello()
    await waitFor(() => expect(captured.callbacks).toBeDefined())
    const sent = screen.getByText('hello')
    act(() => {
      captured.callbacks!.onMeta?.({ conversationId: 'c1', title: 'Hello' })
      captured.callbacks!.onPart?.({ type: 'part.start', index: 0, part: textStart })
      captured.callbacks!.onPart?.({ type: 'part.delta', index: 0, delta: { text: 'Hi' } })
    })
    const reply = screen.getByText('Hi')
    act(() => {
      captured.callbacks!.onMessageStart?.('server-m1')
      captured.callbacks!.onMessageEnd?.({ status: 'complete' })
      captured.callbacks!.onDone()
    })
    await waitFor(() => expect(screen.getByRole('textbox')).not.toBeDisabled())
    expect(screen.getByText('hello')).toBe(sent)
    expect(screen.getByText('Hi')).toBe(reply)
  })

  it('shows Stop after message.start and keeps the partial answer when stopped', async () => {
    const captured = captureCreate()
    await sendHello()
    await waitFor(() => expect(captured.callbacks).toBeDefined())
    expect(screen.queryByRole('button', { name: 'Stop response' })).not.toBeInTheDocument()
    act(() => {
      captured.callbacks!.onMeta?.({ conversationId: 'c1', title: 'Hello' })
      captured.callbacks!.onMessageStart?.('m1')
      captured.callbacks!.onPart?.({ type: 'part.start', index: 0, part: textStart })
      captured.callbacks!.onPart?.({
        type: 'part.delta',
        index: 0,
        delta: { text: 'Partial answer' },
      })
    })

    fireEvent.click(screen.getByRole('button', { name: 'Stop response' }))

    expect(captured.signal?.aborted).toBe(true)
    await waitFor(() => expect(screen.getByRole('textbox')).not.toBeDisabled())
    expect(screen.getByText('Partial answer')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send message' })).toBeInTheDocument()
    expect(screen.queryByText(/failed|lost/i)).not.toBeInTheDocument()
  })

  async function startStreaming() {
    const captured = captureCreate()
    await sendHello()
    await waitFor(() => expect(captured.callbacks).toBeDefined())
    act(() => {
      captured.callbacks!.onMeta?.({ conversationId: 'c1', title: 'Hello' })
      captured.callbacks!.onMessageStart?.('m1')
      captured.callbacks!.onPart?.({ type: 'part.start', index: 0, part: textStart })
      captured.callbacks!.onPart?.({ type: 'part.delta', index: 0, delta: { text: 'Partial' } })
    })
    return captured
  }

  it('asks the server to cancel the turn when Stop is pressed', async () => {
    await startStreaming()
    fireEvent.click(screen.getByRole('button', { name: 'Stop response' }))
    expect(mockApi.cancelTurn).toHaveBeenCalledWith('c1', 'm1')
  })

  it('stops quietly when the cancel request fails', async () => {
    mockApi.cancelTurn.mockRejectedValue(new Error('Network error'))
    await startStreaming()
    fireEvent.click(screen.getByRole('button', { name: 'Stop response' }))
    await waitFor(() => expect(screen.getByRole('textbox')).not.toBeDisabled())
    expect(screen.getByText('Partial')).toBeInTheDocument()
    expect(screen.queryByText(/failed|error/i)).not.toBeInTheDocument()
  })

  it('never shows Stop for a v1 stream', async () => {
    const captured = captureCreate()
    await sendHello()
    await waitFor(() => expect(captured.callbacks).toBeDefined())
    act(() => {
      captured.callbacks!.onMeta?.({ conversationId: 'c1', title: 'Hello' })
      captured.callbacks!.onChunk('Old protocol')
    })
    expect(screen.getByText('Old protocol')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Stop response' })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox')).toBeDisabled()
  })
})

describe('ChatPage stream errors', () => {
  const textStart = { id: 'p0', index: 0, type: 'text' as const, text: '' }

  function captureCreate() {
    const captured: { callbacks?: StreamCallbacks } = {}
    mockApi.createConversation.mockImplementation(
      (_msg: string, _mode: string, callbacks: StreamCallbacks) => {
        captured.callbacks = callbacks
        return new Promise(() => {})
      }
    )
    return captured
  }

  async function sendHello() {
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
  }

  it('keeps the partial v2 answer and shows the error when the stream fails after text', async () => {
    const captured = captureCreate()
    await sendHello()
    await waitFor(() => expect(captured.callbacks).toBeDefined())
    act(() => {
      captured.callbacks!.onMeta?.({ conversationId: 'c1', title: 'Hello' })
      captured.callbacks!.onMessageStart?.('m1')
      captured.callbacks!.onPart?.({ type: 'part.start', index: 0, part: textStart })
      captured.callbacks!.onPart?.({ type: 'part.delta', index: 0, delta: { text: 'Partial' } })
      captured.callbacks!.onError('Internal server error')
    })
    expect(screen.getByText('Partial')).toBeInTheDocument()
    expect(screen.getByText('Internal server error')).toBeInTheDocument()
    expect(screen.getByRole('textbox')).not.toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Stop response' })).not.toBeInTheDocument()
  })

  it('removes the v2 placeholder when the stream fails before any text', async () => {
    const captured = captureCreate()
    await sendHello()
    await waitFor(() => expect(captured.callbacks).toBeDefined())
    act(() => {
      captured.callbacks!.onMeta?.({ conversationId: 'c1', title: 'Hello' })
      captured.callbacks!.onMessageStart?.('m1')
      captured.callbacks!.onError('Internal server error')
    })
    expect(screen.queryAllByTestId('message-balloon-assistant')).toHaveLength(0)
    expect(screen.getByText('Internal server error')).toBeInTheDocument()
    expect(screen.getByRole('textbox')).not.toBeDisabled()
  })

  it('still removes the partial answer of a failed v1 stream', async () => {
    const captured = captureCreate()
    await sendHello()
    await waitFor(() => expect(captured.callbacks).toBeDefined())
    act(() => {
      captured.callbacks!.onMeta?.({ conversationId: 'c1', title: 'Hello' })
      captured.callbacks!.onChunk('Old partial')
      captured.callbacks!.onError('Internal server error')
    })
    expect(screen.queryByText('Old partial')).not.toBeInTheDocument()
    expect(screen.getByText('Internal server error')).toBeInTheDocument()
  })
})

describe('ChatPage activities of an unfinished turn', () => {
  const searching = {
    id: 'p0',
    index: 0,
    type: 'activity' as const,
    tool: 'web_search',
    label: 'Searching the web',
    status: 'running' as const,
  }

  function captureCreate() {
    const captured: { callbacks?: StreamCallbacks } = {}
    mockApi.createConversation.mockImplementation(
      (_msg: string, _mode: string, callbacks: StreamCallbacks, signal?: AbortSignal) => {
        captured.callbacks = callbacks
        return new Promise<void>((resolve) =>
          signal?.addEventListener('abort', () => resolve(), { once: true })
        )
      }
    )
    return captured
  }

  async function startSearch() {
    const captured = captureCreate()
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(captured.callbacks).toBeDefined())
    act(() => {
      captured.callbacks!.onMeta?.({ conversationId: 'c1', title: 'Hello' })
      captured.callbacks!.onMessageStart?.('m1')
      captured.callbacks!.onPart?.({ type: 'part.start', index: 0, part: searching })
    })
    expect(screen.getByTestId('activity-row')).toHaveAttribute('data-status', 'running')
    return captured
  }

  it('ends a running activity when the user stops the turn', async () => {
    await startSearch()
    fireEvent.click(screen.getByRole('button', { name: 'Stop response' }))
    await waitFor(() =>
      expect(screen.getByTestId('activity-row')).toHaveAttribute('data-status', 'error')
    )
    expect(screen.getByTestId('activity-row')).toHaveAttribute('aria-busy', 'false')
  })

  it('ends a running activity when a v2 turn with text fails', async () => {
    const captured = await startSearch()
    act(() => {
      captured.callbacks!.onPart?.({
        type: 'part.start',
        index: 1,
        part: { id: 'p1', index: 1, type: 'text', text: '' },
      })
      captured.callbacks!.onPart?.({ type: 'part.delta', index: 1, delta: { text: 'Partial' } })
      captured.callbacks!.onError('Internal server error')
    })
    expect(screen.getByTestId('activity-row')).toHaveAttribute('data-status', 'error')
    expect(screen.getByText('Partial')).toBeInTheDocument()
  })
})

describe('ChatPage thinking indicator', () => {
  const textStart = { id: 'p0', index: 0, type: 'text' as const, text: '' }

  function captureCreate() {
    const captured: { callbacks?: StreamCallbacks } = {}
    mockApi.createConversation.mockImplementation(
      (_msg: string, _mode: string, callbacks: StreamCallbacks, signal?: AbortSignal) => {
        captured.callbacks = callbacks
        return new Promise<void>((resolve) =>
          signal?.addEventListener('abort', () => resolve(), { once: true })
        )
      }
    )
    return captured
  }

  async function sendQuestion() {
    const captured = captureCreate()
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Explain what cpu is' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(captured.callbacks).toBeDefined())
    return captured.callbacks!
  }

  it('shows Thinking… synchronously on send while the API never resolves', () => {
    mockApi.createConversation.mockReturnValue(new Promise(() => {}))
    render(<ChatPage user={fakeUser} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Explain what cpu is' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(within(screen.getByTestId('message-list')).getByRole('status')).toHaveTextContent(
      'Thinking…'
    )
  })

  it('shows Thinking… from the moment the message is sent until the first text', async () => {
    const callbacks = await sendQuestion()
    expect(screen.getByRole('status')).toHaveTextContent('Thinking…')
    act(() => {
      callbacks.onMeta?.({ conversationId: 'c1', title: 'CPU' })
      callbacks.onMessageStart?.('m1')
      callbacks.onPart?.({ type: 'part.start', index: 0, part: textStart })
    })
    expect(screen.getByRole('status')).toHaveTextContent('Thinking…')
    expect(screen.getByRole('button', { name: 'Stop response' })).toBeInTheDocument()
    act(() => {
      callbacks.onPart?.({ type: 'part.delta', index: 0, delta: { text: 'A CPU is' } })
    })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('disappears when the user stops before any content', async () => {
    const callbacks = await sendQuestion()
    act(() => callbacks.onMessageStart?.('m1'))
    fireEvent.click(screen.getByRole('button', { name: 'Stop response' }))
    await waitFor(() => expect(screen.getByRole('textbox')).not.toBeDisabled())
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('disappears when the stream fails before any content', async () => {
    const callbacks = await sendQuestion()
    act(() => {
      callbacks.onMessageStart?.('m1')
      callbacks.onError('Internal server error')
    })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByText('Internal server error')).toBeInTheDocument()
  })

  it('disappears when the turn completes', async () => {
    const callbacks = await sendQuestion()
    act(() => {
      callbacks.onMessageStart?.('m1')
      callbacks.onMessageEnd?.({ status: 'complete' })
      callbacks.onDone()
    })
    await waitFor(() => expect(screen.getByRole('textbox')).not.toBeDisabled())
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})

describe('ChatPage switching between conversations with diagrams', () => {
  function diagramReply(id: string, title: string, kind: 'flowchart' | 'state', nodeIds: string[]) {
    return {
      id,
      role: 'assistant',
      content: title,
      createdAt: '2026-12-15T00:00:00.000Z',
      parts: [
        {
          id: 'p0',
          index: 0,
          type: 'ui',
          component: kind === 'flowchart' ? 'flowchart' : 'state_diagram',
          version: 1,
          props: {
            kind,
            title,
            direction: null,
            nodes: nodeIds.map((nodeId) => ({
              id: nodeId,
              label: nodeId.toUpperCase(),
              shape: null,
              tone: null,
            })),
            edges: [{ from: nodeIds[0], to: nodeIds[1], label: null }],
            caption: null,
          },
          fallbackText: title,
        },
      ],
    }
  }

  it('draws the other conversation diagram when both sit at the same message index and part id', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
      { id: 'c2', title: 'Chat 2', lastMessage: '', updatedAt: '' },
    ])
    mockApi.getMessages.mockImplementation((id: string) =>
      Promise.resolve(
        id === 'c1'
          ? [
              { id: 'c1-u', role: 'user', content: 'flow please', createdAt: '' },
              diagramReply('c1-a', 'Release', 'flowchart', ['open', 'merged']),
            ]
          : [
              { id: 'c2-u', role: 'user', content: 'states please', createdAt: '' },
              diagramReply('c2-a', 'Lights', 'state', ['green', 'red']),
            ]
      )
    )

    render(<ChatPage user={fakeUser} />)

    fireEvent.click(await screen.findByText('Chat 1'))
    await screen.findByRole('img', { name: 'Flowchart: Release' })

    fireEvent.click(await screen.findByText('Chat 2'))

    const image = await screen.findByRole('img', { name: 'State diagram: Lights' })
    expect(
      [...image.querySelectorAll('[data-node]')].map((n) => n.getAttribute('data-node'))
    ).toEqual(['green', 'red'])
  })
})

describe('ChatPage switching between conversations with charts', () => {
  function chartReply(id: string, title: string) {
    return {
      id,
      role: 'assistant',
      content: title,
      createdAt: '2026-12-15T00:00:00.000Z',
      parts: [
        {
          id: 'p0',
          index: 0,
          type: 'ui',
          component: 'line_chart',
          version: 1,
          props: {
            kind: 'line',
            title,
            x: { label: 'Month', type: 'category', values: ['Jan', 'Feb', 'Mar'] },
            series: [{ label: title, values: [1, 2, 3] }],
            yLabel: null,
            unit: null,
            stacked: null,
          },
          fallbackText: title,
        },
      ],
    }
  }

  it('does not carry an opened chart table over to the chart at the same position in another conversation', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
      { id: 'c2', title: 'Chat 2', lastMessage: '', updatedAt: '' },
    ])
    mockApi.getMessages.mockImplementation((id: string) =>
      Promise.resolve(
        id === 'c1'
          ? [
              { id: 'c1-u', role: 'user', content: 'rain', createdAt: '' },
              chartReply('c1-a', 'Rain'),
            ]
          : [{ id: 'c2-u', role: 'user', content: 'sun', createdAt: '' }, chartReply('c2-a', 'Sun')]
      )
    )

    render(<ChatPage user={fakeUser} />)

    fireEvent.click(await screen.findByText('Chat 1'))
    await screen.findByRole('img', { name: 'Rain' })
    fireEvent.click(screen.getByRole('button', { name: 'Show table' }))
    expect(screen.getByRole('button', { name: 'Hide table' })).toBeInTheDocument()

    fireEvent.click(await screen.findByText('Chat 2'))
    await screen.findByRole('img', { name: 'Sun' })

    expect(screen.getByRole('button', { name: 'Show table' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Hide table' })).not.toBeInTheDocument()
  })
})

describe('ChatPage history loads that arrive late', () => {
  function deferredMessages() {
    let resolve: (msgs: unknown[]) => void = () => {}
    const promise = new Promise<unknown[]>((r) => (resolve = r))
    return { promise, resolve }
  }

  async function openConversation(title: string) {
    fireEvent.click(await screen.findByText(title))
  }

  it('switching A to B while A loads shows B, even when A answers last', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'a', title: 'Chat A', lastMessage: '', updatedAt: '' },
      { id: 'b', title: 'Chat B', lastMessage: '', updatedAt: '' },
    ])
    const slowA = deferredMessages()
    mockApi.getMessages.mockImplementation((id: string) =>
      id === 'a'
        ? slowA.promise
        : Promise.resolve([
            { role: 'user', content: 'question in B', createdAt: '' },
            { role: 'assistant', content: 'answer in B', createdAt: '' },
          ])
    )
    render(<ChatPage user={fakeUser} />)
    await openConversation('Chat A')
    await openConversation('Chat B')
    expect(await screen.findByText('answer in B')).toBeInTheDocument()

    await act(async () => {
      slowA.resolve([
        { role: 'user', content: 'question in A', createdAt: '' },
        { role: 'assistant', content: 'answer in A', createdAt: '' },
      ])
    })

    expect(screen.getByText('answer in B')).toBeInTheDocument()
    expect(screen.queryByText('answer in A')).not.toBeInTheDocument()
  })

  it('New chat while a conversation loads stays empty', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'a', title: 'Chat A', lastMessage: '', updatedAt: '' },
    ])
    const slowA = deferredMessages()
    mockApi.getMessages.mockReturnValue(slowA.promise)
    render(<ChatPage user={fakeUser} />)
    await openConversation('Chat A')
    fireEvent.click(sidebar().getByRole('button', { name: 'New chat' }))

    await act(async () => {
      slowA.resolve([{ role: 'assistant', content: 'answer in A', createdAt: '' }])
    })

    expect(screen.getByText('Start a conversation')).toBeInTheDocument()
    expect(screen.queryByText('answer in A')).not.toBeInTheDocument()
  })

  it('a failed load that was superseded shows no error', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'a', title: 'Chat A', lastMessage: '', updatedAt: '' },
      { id: 'b', title: 'Chat B', lastMessage: '', updatedAt: '' },
    ])
    let failA: (error: Error) => void = () => {}
    mockApi.getMessages.mockImplementation((id: string) =>
      id === 'a'
        ? new Promise((_resolve, reject) => (failA = reject))
        : Promise.resolve([{ role: 'assistant', content: 'answer in B', createdAt: '' }])
    )
    render(<ChatPage user={fakeUser} />)
    await openConversation('Chat A')
    await openConversation('Chat B')
    await screen.findByText('answer in B')

    await act(async () => {
      failA(new Error('Network error'))
    })

    expect(screen.queryByText('Failed to load messages')).not.toBeInTheDocument()
  })
})

describe('ChatPage sending after a failed history load', () => {
  beforeEach(() => {
    mockApi.getMessages.mockReset()
    mockApi.sendMessage.mockReset()
  })

  const stored: Message[] = [
    { id: 'u0', role: 'user', content: 'Earlier question', createdAt: '' },
    { id: 'a0', role: 'assistant', content: 'Earlier answer', createdAt: '', status: 'complete' },
  ]
  const answers =
    (text: string) => (_id: string, _msg: string, _mode: string, callbacks: StreamCallbacks) => {
      callbacks.onAccepted?.()
      callbacks.onChunk(text)
      callbacks.onDone()
      return Promise.resolve()
    }

  async function openFailedConversation() {
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
    ])
    render(<ChatPage user={fakeUser} />)
    fireEvent.click(await sidebar().findByText('Chat 1'))
    await waitFor(() => expect(mockApi.getMessages).toHaveBeenCalledTimes(1))
    await screen.findByText('Failed to load messages')
  }

  function send(text: string) {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
  }

  it('loads the conversation before a plain Send, so the reply lands under its history', async () => {
    mockApi.getMessages.mockRejectedValueOnce(new Error('offline'))
    mockApi.getMessages.mockResolvedValueOnce(stored)
    mockApi.sendMessage.mockImplementationOnce(answers('Next answer'))
    await openFailedConversation()

    send('Next question')

    await screen.findByText('Next answer')
    expect(screen.getByText('Earlier answer')).toBeInTheDocument()
    expect(mockApi.sendMessage.mock.calls[0].slice(0, 2)).toEqual(['c1', 'Next question'])
    expect(mockApi.getMessages.mock.invocationCallOrder[1]).toBeLessThan(
      mockApi.sendMessage.mock.invocationCallOrder[0]
    )
    expect(mockApi.createConversation).not.toHaveBeenCalled()
  })

  it('does not put the message into another chat opened while it waits for its history', async () => {
    let resolveFirst: (msgs: Message[]) => void = () => {}
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '' },
      { id: 'c2', title: 'Chat 2', lastMessage: '', updatedAt: '' },
    ])
    mockApi.getMessages.mockRejectedValueOnce(new Error('offline'))
    mockApi.getMessages.mockReturnValueOnce(
      new Promise<Message[]>((resolve) => (resolveFirst = resolve))
    )
    mockApi.getMessages.mockResolvedValueOnce([
      { id: 'u2', role: 'user', content: 'Chat 2 question', createdAt: '' },
    ])
    render(<ChatPage user={fakeUser} />)
    fireEvent.click(await sidebar().findByText('Chat 1'))
    await screen.findByText('Failed to load messages')

    send('Next question')
    fireEvent.click(sidebar().getByText('Chat 2'))
    await screen.findByText('Chat 2 question')
    await act(async () => resolveFirst(stored))

    expect(screen.queryByText('Next question')).not.toBeInTheDocument()
    expect(mockApi.sendMessage).not.toHaveBeenCalled()
  })

  it('keeps the message unsent with Retry when the conversation still does not load', async () => {
    mockApi.getMessages.mockRejectedValueOnce(new Error('offline'))
    mockApi.getMessages.mockRejectedValueOnce(new Error('offline'))
    await openFailedConversation()

    send('Next question')

    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(screen.getByText('Next question')).toBeInTheDocument()
    expect(mockApi.sendMessage).not.toHaveBeenCalled()
    expect(mockApi.createConversation).not.toHaveBeenCalled()

    mockApi.getMessages.mockResolvedValueOnce(stored)
    mockApi.sendMessage.mockImplementationOnce(answers('Next answer'))
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await screen.findByText('Next answer')
    expect(screen.getByText('Earlier answer')).toBeInTheDocument()
    expect(mockApi.sendMessage.mock.calls[0].slice(0, 2)).toEqual(['c1', 'Next question'])
    expect(screen.getAllByText('Next question')).toHaveLength(1)
  })
})

describe('ChatPage output mode', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_GENUI_OUTPUT_MODES', 'openui,a2ui')
    mockApi.createConversation.mockReturnValue(new Promise(() => {}))
    mockApi.sendMessage.mockReturnValue(new Promise(() => {}))
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  function chip() {
    return screen.getByRole('button', { name: /^output mode:/i })
  }

  function pick(label: RegExp) {
    fireEvent.click(chip())
    fireEvent.click(screen.getByRole('radio', { name: label }))
  }

  async function openChat(title: string) {
    await waitFor(() => screen.getByText(title))
    fireEvent.click(screen.getByText(title))
  }

  function send(text: string) {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
  }

  it('hides the picker when only tools is available', () => {
    vi.stubEnv('VITE_GENUI_OUTPUT_MODES', '')
    render(<ChatPage user={fakeUser} />)
    expect(screen.queryByRole('button', { name: /^output mode:/i })).not.toBeInTheDocument()
  })

  it('starts a new chat on Tools', () => {
    render(<ChatPage user={fakeUser} />)
    expect(chip()).toHaveTextContent('Tools')
  })

  it('sends a new chat with the selected mode', () => {
    render(<ChatPage user={fakeUser} />)
    pick(/openui lang/i)
    expect(chip()).toHaveTextContent('OpenUI Lang')
    send('hello')
    expect(mockApi.createConversation).toHaveBeenCalledWith(
      'hello',
      'openui',
      expect.anything(),
      expect.anything(),
      expect.any(String)
    )
  })

  it('retries an unsent message with the mode it was sent in', async () => {
    mockApi.createConversation.mockRejectedValueOnce(new Error('Network error'))
    render(<ChatPage user={fakeUser} />)
    pick(/openui lang/i)
    send('hello')
    await screen.findByRole('button', { name: 'Retry' })
    pick(/a2ui/i)
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(mockApi.createConversation).toHaveBeenCalledTimes(2))
    expect(mockApi.createConversation.mock.calls[1].slice(0, 2)).toEqual(['hello', 'openui'])
  })

  it('shows the stored mode of a loaded conversation and sends with it', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '', outputMode: 'a2ui' },
    ])
    mockApi.getMessages.mockResolvedValue([])
    render(<ChatPage user={fakeUser} />)
    await openChat('Chat 1')
    await waitFor(() => expect(chip()).toHaveTextContent('A2UI'))
    send('again')
    expect(mockApi.sendMessage).toHaveBeenCalledWith(
      'c1',
      'again',
      'a2ui',
      expect.anything(),
      expect.anything(),
      expect.any(String)
    )
  })

  it('shows Tools for a stored mode that is not available', async () => {
    vi.stubEnv('VITE_GENUI_OUTPUT_MODES', 'openui')
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '', outputMode: 'a2ui' },
    ])
    mockApi.getMessages.mockResolvedValue([])
    render(<ChatPage user={fakeUser} />)
    await openChat('Chat 1')
    expect(chip()).toHaveTextContent('Tools')
  })

  it('New chat resets the mode to Tools', () => {
    render(<ChatPage user={fakeUser} />)
    pick(/a2ui/i)
    fireEvent.click(sidebar().getByRole('button', { name: 'New chat' }))
    expect(chip()).toHaveTextContent('Tools')
  })

  it('opening another chat drops an unsent choice', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '', outputMode: 'tools' },
    ])
    mockApi.getMessages.mockResolvedValue([])
    render(<ChatPage user={fakeUser} />)
    pick(/openui lang/i)
    await openChat('Chat 1')
    expect(chip()).toHaveTextContent('Tools')
  })

  it('remembers the mode a chat was sent with when switching back to it', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '', outputMode: 'tools' },
      { id: 'c2', title: 'Chat 2', lastMessage: '', updatedAt: '', outputMode: 'tools' },
    ])
    mockApi.getMessages.mockResolvedValue([])
    mockApi.sendMessage.mockImplementation(
      (_id: string, _msg: string, _mode: string, callbacks: StreamCallbacks) => {
        callbacks.onDone()
        return Promise.resolve()
      }
    )
    render(<ChatPage user={fakeUser} />)
    await openChat('Chat 1')
    pick(/openui lang/i)
    send('hi')
    await waitFor(() => expect(screen.getByRole('textbox')).not.toBeDisabled())
    await openChat('Chat 2')
    expect(chip()).toHaveTextContent('Tools')
    await openChat('Chat 1')
    expect(chip()).toHaveTextContent('OpenUI Lang')
  })

  it('deleting the active chat resets the mode to Tools for the next new chat', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: '', outputMode: 'tools' },
    ])
    mockApi.getMessages.mockResolvedValue([])
    mockApi.deleteConversation.mockResolvedValue(undefined)
    render(<ChatPage user={fakeUser} />)
    await openChat('Chat 1')
    pick(/a2ui/i)
    fireEvent.click(screen.getByRole('button', { name: 'Delete conversation' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(mockApi.deleteConversation).toHaveBeenCalledWith('c1'))
    await waitFor(() => expect(chip()).toHaveTextContent('Tools'))
    send('fresh')
    expect(mockApi.createConversation).toHaveBeenCalledWith(
      'fresh',
      'tools',
      expect.anything(),
      expect.anything(),
      expect.any(String)
    )
  })

  it('deleting another chat keeps the unsent choice', async () => {
    mockApi.listConversations.mockResolvedValue([
      { id: 'c2', title: 'Chat 2', lastMessage: '', updatedAt: '', outputMode: 'tools' },
    ])
    mockApi.deleteConversation.mockResolvedValue(undefined)
    render(<ChatPage user={fakeUser} />)
    pick(/a2ui/i)
    await waitFor(() => screen.getByText('Chat 2'))
    fireEvent.click(screen.getByRole('button', { name: 'Delete conversation' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(mockApi.deleteConversation).toHaveBeenCalledWith('c2'))
    expect(chip()).toHaveTextContent('A2UI')
  })

  it('cannot change the mode while a reply streams', () => {
    render(<ChatPage user={fakeUser} />)
    send('hello')
    expect(chip()).toBeDisabled()
  })
})

describe('ChatPage never drops a user message', () => {
  const offline = () => Promise.reject(new Error('offline'))
  const firstId = () => mockApi.createConversation.mock.calls[0][4]
  const stored = (status: 'complete' | 'interrupted') => [
    { id: firstId(), role: 'user', content: 'hello', createdAt: '' },
    { id: 'r1', role: 'assistant', content: 'Stored answer', createdAt: '', status },
  ]
  const accept = (text: string, conversationId?: string) => (callbacks: StreamCallbacks) => {
    callbacks.onAccepted?.()
    if (conversationId) callbacks.onMeta?.({ conversationId, title: `Title ${conversationId}` })
    callbacks.onChunk(text)
    callbacks.onDone()
    return Promise.resolve()
  }
  const created =
    (conversationId: string, text: string) =>
    (_msg: string, _mode: string, callbacks: StreamCallbacks) =>
      accept(text, conversationId)(callbacks)
  const replied =
    (text: string) => (_id: string, _msg: string, _mode: string, callbacks: StreamCallbacks) =>
      accept(text)(callbacks)

  function type(text: string) {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
  }

  async function failHello() {
    mockApi.createConversation.mockRejectedValueOnce(new Error('Network error'))
    render(<ChatPage user={fakeUser} />)
    type('hello')
    await screen.findByRole('button', { name: 'Retry' })
  }

  async function retryStoredHello(...loads: (() => Promise<unknown>)[]) {
    for (const load of loads) mockApi.getMessages.mockImplementationOnce(load)
    await failHello()
    mockApi.createConversation.mockRejectedValueOnce(new MessageAlreadySentError('c1'))
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  }

  async function sendWhileStoredHistoryLoads() {
    let finishLoad = () => {}
    mockApi.getMessages.mockImplementationOnce(
      () => new Promise((resolve) => (finishLoad = () => resolve(stored('complete'))))
    )
    mockApi.sendMessage.mockImplementationOnce(replied('Next answer'))
    await retryStoredHello()
    await waitFor(() => expect(mockApi.getMessages).toHaveBeenCalledWith('c1'))
    type('next')
    await screen.findByText('Next answer')
    await act(async () => finishLoad())
  }

  async function loadAgainAfterFailure() {
    await retryStoredHello(offline, () => Promise.resolve(stored('complete')))
    fireEvent.click(await screen.findByRole('button', { name: 'Load again' }))
  }

  async function retryAfterFailedSwitch() {
    mockApi.createConversation.mockRejectedValueOnce(new Error('Network error'))
    mockApi.createConversation.mockImplementationOnce(created('c1', 'Answer to B'))
    mockApi.createConversation.mockImplementationOnce(created('c2', 'Answer to A'))
    mockApi.sendMessage.mockRejectedValueOnce(new Error('Network error'))
    mockApi.sendMessage.mockImplementationOnce(replied('Answer to F'))
    mockApi.getMessages.mockImplementationOnce(offline)
    mockApi.getMessages.mockImplementationOnce(async () => [
      { id: 'b', role: 'user', content: 'B', createdAt: '' },
      { id: 'rb', role: 'assistant', content: 'Answer to B', createdAt: '', status: 'complete' },
    ])
    render(<ChatPage user={fakeUser} />)
    type('A')
    await screen.findByRole('button', { name: 'Retry' })
    type('B')
    await screen.findByText('Answer to B')
    type('F')
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(2))
    fireEvent.click(screen.getAllByRole('button', { name: 'Retry' })[0])
    await screen.findByText('Answer to A')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('Failed to load messages')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  }

  it.each([
    {
      path: 'the send fails before the server accepts it',
      run: failHello,
      question: 'hello',
      shows: 'Retry',
    },
    {
      path: 'a retry is already stored and its history loads',
      run: () => retryStoredHello(() => Promise.resolve(stored('complete'))),
      question: 'hello',
      shows: 'Stored answer',
    },
    {
      path: 'a retry is already stored and its reply was interrupted',
      run: () => retryStoredHello(() => Promise.resolve(stored('interrupted'))),
      question: 'hello',
      shows: 'Ask again',
    },
    {
      path: 'a retry is already stored and its history fails to load',
      run: () => retryStoredHello(offline),
      question: 'hello',
      shows: 'Load again',
    },
    {
      path: 'the user sends another message while the stored history loads',
      run: sendWhileStoredHistoryLoads,
      question: 'hello',
      shows: 'Load again',
    },
    {
      path: 'loading again after a failed load shows the stored history',
      run: loadAgainAfterFailure,
      question: 'hello',
      shows: 'Stored answer',
    },
    {
      path: 'a retry follows a failed switch to its conversation',
      run: retryAfterFailedSwitch,
      question: 'F',
      shows: 'Answer to F',
      history: ['B', 'F'],
    },
  ])('keeps the message when $path', async ({ run, question, shows, history }) => {
    await run()

    const button = ['Retry', 'Ask again', 'Load again'].includes(shows)
    if (button) await screen.findByRole('button', { name: shows })
    else await screen.findByText(shows)
    const userTexts = screen.getAllByTestId('message-balloon-user').map((b) => b.textContent)
    expect(userTexts.filter((text) => text === question)).toHaveLength(1)
    if (history) expect(userTexts).toEqual(history)
  })
})
