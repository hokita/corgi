import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { createRef } from 'react'
import Button from './Button'

describe('Button', () => {
  it('renders type="button" by default', () => {
    render(<Button variant="primary">Go</Button>)
    expect(screen.getByRole('button', { name: 'Go' })).toHaveAttribute('type', 'button')
  })

  it('primary uses the accent token', () => {
    render(<Button variant="primary">Go</Button>)
    expect(screen.getByRole('button').className).toContain('bg-accent')
  })

  it('secondary keeps disabled text readable', () => {
    render(
      <Button variant="secondary" disabled>
        Go
      </Button>
    )
    expect(screen.getByRole('button').className).toContain('disabled:text-gray-500')
  })

  it('shows a focus ring on keyboard focus in every variant', () => {
    for (const variant of ['primary', 'secondary', 'icon'] as const) {
      const { unmount } = render(<Button variant={variant}>Go</Button>)
      expect(screen.getByRole('button').className).toContain('focus-visible:outline-accent')
      unmount()
    }
  })

  it('control shape uses the control radius and round shape is fully rounded', () => {
    const { rerender } = render(<Button variant="primary">Go</Button>)
    expect(screen.getByRole('button').className).toContain('rounded-control')
    rerender(
      <Button variant="primary" shape="round">
        Go
      </Button>
    )
    expect(screen.getByRole('button').className).toContain('rounded-full')
    expect(screen.getByRole('button').className).not.toContain('rounded-control')
  })

  it('dims a disabled primary unless it is pressed', () => {
    render(
      <Button variant="primary" aria-pressed disabled>
        Yes
      </Button>
    )
    const classes = screen.getByRole('button', { name: 'Yes' }).className.split(' ')
    expect(classes).toContain('not-aria-pressed:disabled:opacity-40')
    expect(classes).not.toContain('disabled:opacity-40')
  })

  it('passes clicks, labels and extra classes through', () => {
    const onClick = vi.fn()
    render(
      <Button variant="icon" aria-label="Send message" className="w-10" onClick={onClick}>
        <span />
      </Button>
    )
    const button = screen.getByRole('button', { name: 'Send message' })
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledOnce()
    expect(button.className).toContain('w-10')
  })

  it('passes its ref to the button element', () => {
    const ref = createRef<HTMLButtonElement>()
    render(
      <Button ref={ref} variant="icon">
        Close
      </Button>
    )
    expect(ref.current).toBe(screen.getByRole('button', { name: 'Close' }))
  })
})
