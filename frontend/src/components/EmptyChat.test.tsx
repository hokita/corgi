import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { EmptyChatHeading, EmptyChatStarters } from './EmptyChat'

describe('EmptyChat', () => {
  it('names the empty chat with a top-level heading in dark text', () => {
    render(<EmptyChatHeading />)
    const heading = screen.getByRole('heading', { level: 1, name: 'Start a conversation' })
    expect(heading).toHaveClass('text-gray-900')
  })

  it('offers both starters and sends the one picked', () => {
    const onStarter = vi.fn()
    render(<EmptyChatStarters onStarter={onStarter} disabled={false} />)
    fireEvent.click(screen.getByRole('button', { name: /Claude Code News/ }))
    expect(onStarter).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: /Morning Briefing/ })).toBeEnabled()
  })

  it('disables the starters while a reply is on its way', () => {
    render(<EmptyChatStarters onStarter={vi.fn()} disabled />)
    expect(screen.getByRole('button', { name: /Morning Briefing/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Claude Code News/ })).toBeDisabled()
  })
})
