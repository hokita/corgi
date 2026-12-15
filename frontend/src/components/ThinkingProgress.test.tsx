import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import ThinkingProgress from './ThinkingProgress'

describe('ThinkingProgress', () => {
  it('announces Thinking… as a polite status by default', () => {
    render(<ThinkingProgress />)
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent('Thinking…')
    expect(status).toHaveAttribute('aria-live', 'polite')
  })

  it('shows the given step instead', () => {
    render(<ThinkingProgress step="Analyzing your message..." />)
    expect(screen.getByRole('status')).toHaveTextContent('Analyzing your message...')
  })

  it('uses the same spinner row as running activities', () => {
    render(<ThinkingProgress />)
    const status = screen.getByRole('status')
    expect(status).toHaveAttribute('aria-busy', 'true')
    expect(status.className).toContain('text-xs text-gray-500')
    const spinner = status.querySelector('svg')
    expect(spinner).toHaveClass('fa-spin')
    expect(spinner).toHaveAttribute('aria-hidden', 'true')
  })
})
