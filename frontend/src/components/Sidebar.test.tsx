import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../firebase', () => ({ auth: {} }))
vi.mock('firebase/auth', () => ({ signOut: vi.fn() }))

import { signOut } from 'firebase/auth'
import Sidebar from './Sidebar'
import { BUILD_ID } from '../buildId'
import type { Conversation } from '../types'

const account = { displayName: 'Jane Doe', photoURL: null, email: 'jane@example.com' }

function conv(id: string, title: string): Conversation {
  return { id, title, lastMessage: '', updatedAt: new Date().toISOString() }
}

function renderSidebar(overrides: { busy?: boolean } = {}) {
  const props = { onSelect: vi.fn(), onNewChat: vi.fn(), onDelete: vi.fn() }
  render(
    <Sidebar
      conversations={[conv('c1', 'Chat 1'), conv('c2', 'Chat 2')]}
      status="ready"
      onRetry={() => {}}
      activeId="c1"
      onSelect={props.onSelect}
      onDelete={props.onDelete}
      account={account}
      onNewChat={props.onNewChat}
      busy={overrides.busy ?? false}
    />
  )
  return props
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('Sidebar', () => {
  it('is the Conversations navigation, shown from 1024px', () => {
    renderSidebar()
    const nav = screen.getByRole('navigation', { name: 'Conversations' })
    expect(nav).toHaveClass('hidden', 'lg:flex')
  })

  it('lists conversations and selects one', () => {
    const { onSelect } = renderSidebar()
    const nav = screen.getByRole('navigation', { name: 'Conversations' })
    fireEvent.click(within(nav).getByRole('button', { name: 'Chat 2' }))
    expect(onSelect).toHaveBeenCalledWith('c2')
  })

  it('New chat calls onNewChat', () => {
    const { onNewChat } = renderSidebar()
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }))
    expect(onNewChat).toHaveBeenCalledTimes(1)
  })

  it('disables New chat while a reply streams', () => {
    renderSidebar({ busy: true })
    expect(screen.getByRole('button', { name: 'New chat' })).toBeDisabled()
  })

  it('Sign out signs out', () => {
    renderSidebar()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('shows who is signed in and the build', () => {
    renderSidebar()
    expect(screen.getByText('Jane Doe')).toBeInTheDocument()
    expect(screen.getByText(`Build ${BUILD_ID}`)).toBeInTheDocument()
  })
})
