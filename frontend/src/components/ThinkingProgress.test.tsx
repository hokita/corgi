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

  it('renders as a gray assistant bubble with a spinner and text-sm', () => {
    render(<ThinkingProgress />)
    const status = screen.getByRole('status')
    expect(status).toHaveAttribute('aria-busy', 'true')
    expect(status).toHaveClass('bg-gray-200', 'rounded-[18px_18px_18px_4px]', 'text-sm')
    expect(status.className).not.toMatch(/animate-|transition|opacity-0/)
    const spinner = status.querySelector('svg')
    expect(spinner).toHaveClass('fa-spin')
    expect(spinner).toHaveAttribute('aria-hidden', 'true')
  })
})
