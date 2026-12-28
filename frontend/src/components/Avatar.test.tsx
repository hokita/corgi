import { fireEvent, render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import Avatar from './Avatar'

const account = { displayName: 'Jane Doe', email: 'jane@example.com' }

describe('Avatar', () => {
  it('shows the photo when there is one', () => {
    render(<Avatar account={{ ...account, photoURL: 'https://example.com/a.jpg' }} />)
    expect(screen.getByRole('img', { name: 'Jane Doe' })).toHaveAttribute(
      'src',
      'https://example.com/a.jpg'
    )
  })

  it('shows the user icon when there is no photo', () => {
    render(<Avatar account={{ ...account, photoURL: null }} />)
    expect(screen.queryByRole('img', { name: 'Jane Doe' })).not.toBeInTheDocument()
    expect(screen.getByTestId('avatar-fallback')).toBeInTheDocument()
  })

  it('falls back to the user icon when the photo fails to load', () => {
    render(<Avatar account={{ ...account, photoURL: 'https://example.com/broken.jpg' }} />)
    fireEvent.error(screen.getByRole('img', { name: 'Jane Doe' }))
    expect(screen.queryByRole('img', { name: 'Jane Doe' })).not.toBeInTheDocument()
    expect(screen.getByTestId('avatar-fallback')).toBeInTheDocument()
  })
})
