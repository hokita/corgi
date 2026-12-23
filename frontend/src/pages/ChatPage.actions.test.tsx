import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from 'firebase/auth'
import type { Message } from '../types'

vi.mock('../api', () => ({
  api: {
    listConversations: vi.fn(),
    getMessages: vi.fn(),
    createConversation: vi.fn(),
    sendMessage: vi.fn(),
    sendAction: vi.fn(),
    deleteConversation: vi.fn(),
    cancelTurn: vi.fn(),
  },
}))

vi.mock('../firebase', () => ({ auth: {} }))
vi.mock('firebase/auth', () => ({ signOut: vi.fn() }))

vi.mock('../components/MessageList', async () => {
  const { useGenuiActions } = await import('../components/genui/actionsContext')
  return {
    default: function ProbeList({ messages }: { messages: Message[] }) {
      const actions = useGenuiActions()
      return (
        <div>
          {messages.map((m) => (
            <div key={m.id} data-testid={`msg-${m.role}`}>
              {m.content}
              {m.role === 'assistant' && (
                <button
                  disabled={!actions.interactive(m.id)}
                  onClick={() =>
                    actions.sendAction({
                      source: 'a2ui',
                      name: 'Plan my trip',
                      values: { budget: 'moderate', pace: 'relaxed' },
                    })
                  }
                >
                  submit {m.id}
                </button>
              )}
            </div>
          ))}
        </div>
      )
    },
  }
})

import { api } from '../api'
import ChatPage from './ChatPage'

const mockApi = vi.mocked(api)

const fakeUser = { displayName: 'User', photoURL: null, email: 'u@example.com' } as unknown as User

const history: Message[] = [
  { id: 'u1', role: 'user', content: 'Plan Kyoto', createdAt: '' },
  { id: 'a1', role: 'assistant', content: 'Tell me more', createdAt: '', outputMode: 'a2ui' },
  { id: 'u2', role: 'user', content: 'Moderate', createdAt: '' },
  { id: 'a2', role: 'assistant', content: 'Pick a pace', createdAt: '', outputMode: 'a2ui' },
]

beforeEach(() => {
  vi.clearAllMocks()
  mockApi.listConversations.mockResolvedValue([
    { id: 'c1', title: 'Kyoto', lastMessage: '', updatedAt: '', outputMode: 'a2ui' },
  ] as never)
  mockApi.getMessages.mockResolvedValue(history)
  mockApi.sendAction.mockReturnValue(new Promise(() => {}))
})

async function openConversation() {
  render(<ChatPage user={fakeUser} />)
  fireEvent.click(screen.getByRole('button', { name: 'Toggle menu' }))
  await waitFor(() => screen.getByText('Kyoto'))
  fireEvent.click(screen.getByText('Kyoto'))
  await waitFor(() => screen.getByRole('button', { name: 'submit a2' }))
}

describe('ChatPage actions', () => {
  it('only the last assistant message can act', async () => {
    await openConversation()
    expect(screen.getByRole('button', { name: 'submit a1' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'submit a2' })).toBeEnabled()
  })

  it('sends an action in the chat mode and shows it as the user message', async () => {
    await openConversation()
    fireEvent.click(screen.getByRole('button', { name: 'submit a2' }))
    await waitFor(() => expect(mockApi.sendAction).toHaveBeenCalled())
    expect(mockApi.sendAction.mock.calls[0].slice(0, 3)).toEqual([
      'c1',
      { source: 'a2ui', name: 'Plan my trip', values: { budget: 'moderate', pace: 'relaxed' } },
      'tools',
    ])
    expect(mockApi.sendMessage).not.toHaveBeenCalled()
    const users = screen.getAllByTestId('msg-user').map((m) => m.textContent)
    expect(users[users.length - 1]).toBe('Plan my trip: budget=moderate, pace=relaxed')
  })

  it('makes the surfaces read-only while the reply streams', async () => {
    await openConversation()
    fireEvent.click(screen.getByRole('button', { name: 'submit a2' }))
    await waitFor(() => expect(mockApi.sendAction).toHaveBeenCalled())
    for (const button of screen.getAllByRole('button', { name: /^submit/ })) {
      expect(button).toBeDisabled()
    }
  })
})
