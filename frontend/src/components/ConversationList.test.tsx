import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import ConversationList from './ConversationList'
import type { Conversation } from '../types'

function conv(id: string, title: string): Conversation {
  return { id, title, lastMessage: '', updatedAt: new Date().toISOString() }
}

describe('ConversationList', () => {
  it('identifies each conversation row with a data-testid keyed by id', () => {
    render(
      <ConversationList
        conversations={[conv('c1', 'Chat 1'), conv('c2', 'Chat 2')]}
        status="ready"
        onRetry={() => {}}
        activeId={null}
        onSelect={() => {}}
        onDelete={() => {}}
      />
    )
    expect(screen.getByTestId('conversation-row-c1')).toHaveTextContent('Chat 1')
    expect(screen.getByTestId('conversation-row-c2')).toHaveTextContent('Chat 2')
  })

  it('scopes the delete button to its own row', () => {
    const onDelete = vi.fn()
    render(
      <ConversationList
        conversations={[conv('c1', 'Chat 1'), conv('c2', 'Chat 2')]}
        status="ready"
        onRetry={() => {}}
        activeId={null}
        onSelect={() => {}}
        onDelete={onDelete}
      />
    )
    fireEvent.click(
      within(screen.getByTestId('conversation-row-c2')).getByRole('button', {
        name: 'Delete conversation',
      })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledWith('c2')
  })

  function renderList(overrides: { onDelete?: () => void; onSelect?: () => void } = {}) {
    const props = { onDelete: vi.fn(), onSelect: vi.fn(), ...overrides }
    render(
      <ConversationList
        conversations={[conv('c1', 'Chat 1'), conv('c2', 'Chat 2')]}
        status="ready"
        onRetry={() => {}}
        activeId={null}
        onSelect={props.onSelect}
        onDelete={props.onDelete}
      />
    )
    return props
  }

  function tapDelete(id: string) {
    fireEvent.click(
      within(screen.getByTestId(`conversation-row-${id}`)).getByRole('button', {
        name: 'Delete conversation',
      })
    )
  }

  it('asks for confirmation instead of deleting on the first tap', () => {
    const { onDelete, onSelect } = renderList()
    tapDelete('c1')
    expect(onDelete).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this chat?' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription(/"Chat 1" will be deleted\. This cannot be undone\./)
  })

  it('focuses Cancel when the confirmation opens', () => {
    renderList()
    tapDelete('c1')
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  })

  it('deletes the chat once the user confirms', () => {
    const { onDelete } = renderList()
    tapDelete('c2')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(onDelete).toHaveBeenCalledWith('c2')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('keeps the chat when the user cancels', () => {
    const { onDelete, onSelect } = renderList()
    tapDelete('c1')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(onDelete).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('keeps the chat when the user presses Escape', () => {
    const { onDelete } = renderList()
    tapDelete('c1')
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('keeps the chat when the user taps outside the confirmation', () => {
    const { onDelete, onSelect } = renderList()
    tapDelete('c1')
    fireEvent.click(screen.getByTestId('confirm-dialog-backdrop'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(onDelete).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('returns focus to the delete button after cancelling', () => {
    renderList()
    tapDelete('c1')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(
      within(screen.getByTestId('conversation-row-c1')).getByRole('button', {
        name: 'Delete conversation',
      })
    ).toHaveFocus()
  })

  it('keeps Tab focus inside the confirmation', () => {
    renderList()
    tapDelete('c1')
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    const del = screen.getByRole('button', { name: 'Delete' })
    del.focus()
    fireEvent.keyDown(del, { key: 'Tab' })
    expect(cancel).toHaveFocus()
    fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true })
    expect(del).toHaveFocus()
  })

  it('selects a conversation with its title button', () => {
    const { onSelect } = renderList()
    fireEvent.click(screen.getByRole('button', { name: 'Chat 2' }))
    expect(onSelect).toHaveBeenCalledWith('c2')
  })

  it('marks the open conversation as current', () => {
    render(
      <ConversationList
        conversations={[conv('c1', 'Chat 1'), conv('c2', 'Chat 2')]}
        status="ready"
        onRetry={() => {}}
        activeId="c2"
        onSelect={() => {}}
        onDelete={() => {}}
      />
    )
    expect(screen.getByRole('button', { name: 'Chat 2' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: 'Chat 1' })).not.toHaveAttribute('aria-current')
  })

  it('lists conversations under day headings', () => {
    const old = { ...conv('c3', 'Old chat'), updatedAt: '2020-01-01T00:00:00.000Z' }
    render(
      <ConversationList
        conversations={[conv('c1', 'Chat 1'), old]}
        status="ready"
        onRetry={() => {}}
        activeId={null}
        onSelect={() => {}}
        onDelete={() => {}}
      />
    )
    const today = screen.getByRole('list', { name: 'Today' })
    expect(within(today).getByText('Chat 1')).toBeInTheDocument()
    expect(
      within(screen.getByRole('list', { name: 'Older' })).getByText('Old chat')
    ).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Previous 7 days' })).not.toBeInTheDocument()
  })
})
