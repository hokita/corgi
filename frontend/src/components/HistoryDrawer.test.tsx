import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'

vi.mock('../firebase', () => ({ auth: {} }))
vi.mock('firebase/auth', () => ({ signOut: vi.fn() }))

import HistoryDrawer from './HistoryDrawer'
import type { Conversation } from '../types'

const account = { displayName: 'Jane Doe', photoURL: null, email: 'jane@example.com' }

function renderDrawer() {
  const props = { onSelect: vi.fn(), onClose: vi.fn(), onNewChat: vi.fn() }
  const conversations: Conversation[] = [
    { id: 'c1', title: 'Chat 1', lastMessage: '', updatedAt: new Date().toISOString() },
  ]
  render(
    <HistoryDrawer
      conversations={conversations}
      status="ready"
      onRetry={() => {}}
      activeId={null}
      onSelect={props.onSelect}
      onDelete={() => {}}
      account={account}
      onNewChat={props.onNewChat}
      busy={false}
      onClose={props.onClose}
    />
  )
  return props
}

describe('HistoryDrawer', () => {
  it('is a Conversations dialog shown below 1024px', () => {
    renderDrawer()
    const dialog = screen.getByRole('dialog', { name: 'Conversations' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveClass('lg:hidden')
    expect(screen.getByTestId('drawer-scrim')).toHaveClass('lg:hidden')
  })

  it('holds the same list, New chat and Sign out as the sidebar', () => {
    const { onSelect, onNewChat } = renderDrawer()
    const dialog = screen.getByRole('dialog', { name: 'Conversations' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Chat 1' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'New chat' }))
    expect(onSelect).toHaveBeenCalledWith('c1')
    expect(onNewChat).toHaveBeenCalledTimes(1)
    expect(within(dialog).getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('closes with the close button, Escape or a tap on the scrim', () => {
    const { onClose } = renderDrawer()
    fireEvent.click(screen.getByRole('button', { name: 'Close conversations' }))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    fireEvent.click(screen.getByTestId('drawer-scrim'))
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it('moves focus into the drawer when it opens', () => {
    renderDrawer()
    expect(screen.getByRole('button', { name: 'Close conversations' })).toHaveFocus()
  })

  it('brings focus back when it leaves the open drawer', () => {
    renderDrawer()
    const outside = document.createElement('button')
    document.body.appendChild(outside)
    outside.focus()
    expect(screen.getByRole('button', { name: 'Close conversations' })).toHaveFocus()
    outside.remove()
  })
})
