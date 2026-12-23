import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import GenuiActionsProvider from './GenuiActionsProvider'
import { useGenuiActions } from './actionsContext'
import { isAnswered, isInteractive } from './interactive'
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

describe('isAnswered', () => {
  const messages = [msg('u1', 'user'), msg('a1', 'assistant'), msg('u2', 'user')]

  it('is true for a message with a later message after it', () => {
    expect(isAnswered('a1', messages)).toBe(true)
  })

  it('is false for the last message and an unknown id', () => {
    expect(isAnswered('a1', messages.slice(0, 2))).toBe(false)
    expect(isAnswered('missing', messages)).toBe(false)
  })
})

function AnsweredProbe({ id }: { id: string }) {
  return <span>{useGenuiActions().answered(id) ? `answered ${id}` : `open ${id}`}</span>
}

describe('GenuiActionsProvider answered', () => {
  it('marks older messages answered, and not the latest while a reply streams', () => {
    const messages = [
      msg('u1', 'user'),
      msg('a1', 'assistant'),
      msg('u2', 'user'),
      msg('a2', 'assistant'),
    ]
    render(
      <GenuiActionsProvider messages={messages} busy sendAction={vi.fn()}>
        <AnsweredProbe id="a1" />
        <AnsweredProbe id="a2" />
      </GenuiActionsProvider>
    )
    expect(screen.getByText('answered a1')).toBeInTheDocument()
    expect(screen.getByText('open a2')).toBeInTheDocument()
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
