import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import HistoryDrawer from './HistoryDrawer'
import type { Conversation } from '../types'

function conv(id: string, title: string): Conversation {
  return { id, title, lastMessage: '', updatedAt: new Date().toISOString() }
}

describe('HistoryDrawer', () => {
  it('identifies each conversation row with a data-testid keyed by id', () => {
    render(
      <HistoryDrawer
        conversations={[conv('c1', 'Chat 1'), conv('c2', 'Chat 2')]}
        status="ready"
        onRetry={() => {}}
        activeId={null}
        onSelect={() => {}}
        onDelete={() => {}}
        onNewChat={() => {}}
        onClose={() => {}}
      />
    )
    expect(screen.getByTestId('conversation-row-c1')).toHaveTextContent('Chat 1')
    expect(screen.getByTestId('conversation-row-c2')).toHaveTextContent('Chat 2')
  })

  it('scopes the delete button to its own row', () => {
    const onDelete = vi.fn()
    render(
      <HistoryDrawer
        conversations={[conv('c1', 'Chat 1'), conv('c2', 'Chat 2')]}
        status="ready"
        onRetry={() => {}}
        activeId={null}
        onSelect={() => {}}
        onDelete={onDelete}
        onNewChat={() => {}}
        onClose={() => {}}
      />
    )
    const row = screen.getByTestId('conversation-row-c2')
    fireEvent.click(row.querySelector('button')!)
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledWith('c2')
  })

  function renderDrawer(
    overrides: { onDelete?: () => void; onSelect?: () => void; onClose?: () => void } = {}
  ) {
    const props = { onDelete: vi.fn(), onSelect: vi.fn(), onClose: vi.fn(), ...overrides }
    render(
      <HistoryDrawer
        conversations={[conv('c1', 'Chat 1'), conv('c2', 'Chat 2')]}
        status="ready"
        onRetry={() => {}}
        activeId={null}
        onSelect={props.onSelect}
        onDelete={props.onDelete}
        onNewChat={() => {}}
        onClose={props.onClose}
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
    const { onDelete, onSelect } = renderDrawer()
    tapDelete('c1')
    expect(onDelete).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this chat?' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAccessibleDescription(/"Chat 1" will be deleted\. This cannot be undone\./)
  })

  it('focuses Cancel when the confirmation opens', () => {
    renderDrawer()
    tapDelete('c1')
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  })

  it('deletes the chat once the user confirms', () => {
    const { onDelete, onClose } = renderDrawer()
    tapDelete('c2')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(onDelete).toHaveBeenCalledWith('c2')
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('keeps the chat when the user cancels', () => {
    const { onDelete, onSelect, onClose } = renderDrawer()
    tapDelete('c1')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(onDelete).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('keeps the chat when the user presses Escape', () => {
    const { onDelete, onClose } = renderDrawer()
    tapDelete('c1')
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' })
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(onDelete).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('keeps the chat and the drawer when the user taps outside the confirmation', () => {
    const { onDelete, onSelect, onClose } = renderDrawer()
    tapDelete('c1')
    fireEvent.click(screen.getByTestId('confirm-dialog-backdrop'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(onDelete).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('returns focus to the delete button after cancelling', () => {
    renderDrawer()
    tapDelete('c1')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(
      within(screen.getByTestId('conversation-row-c1')).getByRole('button', {
        name: 'Delete conversation',
      })
    ).toHaveFocus()
  })

  it('keeps Tab focus inside the confirmation', () => {
    renderDrawer()
    tapDelete('c1')
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    const del = screen.getByRole('button', { name: 'Delete' })
    del.focus()
    fireEvent.keyDown(del, { key: 'Tab' })
    expect(cancel).toHaveFocus()
    fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true })
    expect(del).toHaveFocus()
  })
})
