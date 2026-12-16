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

  it('renders as a section of a balloon with a spinner and text-sm, without its own bubble', () => {
    render(<ThinkingProgress />)
    const section = screen.getByTestId('thinking-indicator')
    expect(section).toHaveClass('text-sm')
    expect(section).not.toHaveClass('bg-gray-200')
    expect(section.className).not.toMatch(/rounded|animate-|transition|opacity-0/)
    const status = screen.getByRole('status')
    expect(status).toHaveAttribute('aria-busy', 'true')
    const spinner = status.querySelector('svg')
    expect(spinner).toHaveClass('fa-spin')
    expect(spinner).toHaveAttribute('aria-hidden', 'true')
  })

  it('shows no reasoning area without reasoning', () => {
    render(<ThinkingProgress />)
    expect(screen.queryByTestId('thinking-reasoning')).toBeNull()
  })

  it('shows the reasoning title and tail inside the bubble, outside the status', () => {
    render(<ThinkingProgress reasoning={'**Plan** first\n\n**Check** the  sources'} />)
    const status = screen.getByRole('status')
    expect(status).toHaveTextContent(/^Thinking…$/)
    const reasoning = screen.getByTestId('thinking-reasoning')
    expect(screen.getByTestId('thinking-indicator')).toContainElement(reasoning)
    expect(status).not.toContainElement(reasoning)
    expect(reasoning.closest('[aria-live]')).toBeNull()
    expect(screen.getByTestId('thinking-title')).toHaveTextContent(/^Check$/)
    expect(screen.getByTestId('thinking-tail')).toHaveTextContent(/^the sources$/)
  })

  it('keeps the server step as the status label while reasoning shows', () => {
    render(<ThinkingProgress step="Fetching your mistakes..." reasoning="**Plan**" />)
    expect(screen.getByRole('status')).toHaveTextContent(/^Fetching your mistakes\.\.\.$/)
    expect(screen.getByTestId('thinking-title')).toHaveTextContent('Plan')
  })

  it('shows the tail without a title when the summary has no heading', () => {
    render(<ThinkingProgress reasoning="just some words" />)
    expect(screen.queryByTestId('thinking-title')).toBeNull()
    expect(screen.getByTestId('thinking-tail')).toHaveTextContent('just some words')
  })

  it('omits the tail while only a title has streamed', () => {
    render(<ThinkingProgress reasoning="**Plan**" />)
    expect(screen.queryByTestId('thinking-tail')).toBeNull()
  })

  it('clamps the tail to its last lines and lets long words wrap', () => {
    render(<ThinkingProgress reasoning={`**Plan** ${'x'.repeat(400)}`} />)
    const tail = screen.getByTestId('thinking-tail')
    expect(tail).toHaveClass('max-h-[4.5em]', 'overflow-hidden', 'justify-end', 'break-words')
  })

  it('is divided from earlier content in the balloon, but not when it opens the balloon', () => {
    render(<ThinkingProgress reasoning="**Plan** first" />)
    const section = screen.getByTestId('thinking-indicator')
    expect(section).toHaveClass(
      '[&:not(:first-child)]:border-t',
      '[&:not(:first-child)]:border-gray-300',
      '[&:not(:first-child)]:pt-2'
    )
    expect(section).not.toHaveClass('border-t')
    expect(screen.getByRole('status')).toHaveTextContent(/^Thinking…$/)
    expect(screen.getByTestId('thinking-title')).toHaveTextContent('Plan')
  })
})
