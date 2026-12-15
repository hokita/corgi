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
vi.mock('../firebase', () => ({ auth: {} }))
vi.mock('firebase/auth', () => ({ signOut: vi.fn() }))

import ChatPage from './ChatPage'

const fakeUser = { displayName: 'User', photoURL: null, email: 't@example.com' } as unknown as User
const updateReady = () => act(() => handlers.current!.onUpdateReady())

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  vi.stubGlobal('location', { reload: vi.fn() })
})

afterEach(() => {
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
    expect(sessionStorage.getItem('corgi:draft')).toBe('half a thought')
  })
})
