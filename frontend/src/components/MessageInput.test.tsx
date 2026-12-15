import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import MessageInput from './MessageInput'

describe('MessageInput stop button', () => {
  it('shows the send button when the stream cannot be stopped', () => {
    render(<MessageInput onSend={vi.fn()} disabled />)
    expect(screen.getByRole('button', { name: 'Send message' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Stop response' })).not.toBeInTheDocument()
  })

  it('replaces send with an enabled stop button while a stream can be stopped', () => {
    const onStop = vi.fn()
    render(<MessageInput onSend={vi.fn()} disabled stoppable onStop={onStop} />)
    expect(screen.queryByRole('button', { name: 'Send message' })).not.toBeInTheDocument()
    const stop = screen.getByRole('button', { name: 'Stop response' })
    expect(stop).toBeEnabled()
    fireEvent.click(stop)
    expect(onStop).toHaveBeenCalledTimes(1)
  })

  it('keeps the textarea disabled while stoppable', () => {
    render(<MessageInput onSend={vi.fn()} disabled stoppable onStop={vi.fn()} />)
    expect(screen.getByRole('textbox')).toBeDisabled()
  })
})

describe('MessageInput draft', () => {
  it('starts with initialText', () => {
    render(<MessageInput onSend={vi.fn()} disabled={false} initialText="restored draft" />)
    expect(screen.getByRole('textbox')).toHaveValue('restored draft')
  })

  it('reports every edit through onDraftChange, and an empty draft after send', () => {
    const onDraftChange = vi.fn()
    render(<MessageInput onSend={vi.fn()} disabled={false} onDraftChange={onDraftChange} />)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hi' } })
    expect(onDraftChange).toHaveBeenLastCalledWith('hi')
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(onDraftChange).toHaveBeenLastCalledWith('')
  })
})
