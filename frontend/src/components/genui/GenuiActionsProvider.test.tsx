import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import GenuiActionsProvider from './GenuiActionsProvider'
import { useGenuiActions } from './actionsContext'
import { isInteractive } from './interactive'
import type { Message } from '../../types'

function msg(id: string, role: Message['role']): Message {
  return { id, role, content: id, createdAt: '2026-12-23T00:00:00.000Z' }
}

describe('isInteractive', () => {
  const messages = [
    msg('u1', 'user'),
    msg('a1', 'assistant'),
    msg('u2', 'user'),
    msg('a2', 'assistant'),
  ]

  it('is true for the last assistant message', () => {
    expect(isInteractive('a2', messages)).toBe(true)
  })

  it('older surfaces are read-only', () => {
    expect(isInteractive('a1', messages)).toBe(false)
  })

  it('is false for an assistant message followed by a user message', () => {
    expect(isInteractive('a2', [...messages, msg('u3', 'user')])).toBe(false)
  })

  it('is false for a user message and an unknown id', () => {
    expect(isInteractive('u2', messages)).toBe(false)
    expect(isInteractive('missing', messages)).toBe(false)
  })
})

function Probe({ id }: { id: string }) {
  const actions = useGenuiActions()
  return (
    <button
      disabled={!actions.interactive(id)}
      onClick={() => actions.sendAction({ source: 'openui', name: 'Go', values: {} })}
    >
      act {id}
    </button>
  )
}

describe('GenuiActionsProvider', () => {
  const messages = [msg('u1', 'user'), msg('a1', 'assistant')]

  it('lets the last assistant message send an action', () => {
    const sendAction = vi.fn()
    render(
      <GenuiActionsProvider messages={messages} busy={false} sendAction={sendAction}>
        <Probe id="a1" />
      </GenuiActionsProvider>
    )
    const button = screen.getByRole('button', { name: 'act a1' })
    expect(button).toBeEnabled()
    button.click()
    expect(sendAction).toHaveBeenCalledWith({ source: 'openui', name: 'Go', values: {} })
  })

  it('makes every surface read-only while a reply is streaming', () => {
    render(
      <GenuiActionsProvider messages={messages} busy sendAction={vi.fn()}>
        <Probe id="a1" />
      </GenuiActionsProvider>
    )
    expect(screen.getByRole('button', { name: 'act a1' })).toBeDisabled()
  })

  it('is read-only outside a provider', () => {
    render(<Probe id="a1" />)
    expect(screen.getByRole('button', { name: 'act a1' })).toBeDisabled()
  })
})
