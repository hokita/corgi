import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import ExternalLink from './ExternalLink'

describe('ExternalLink', () => {
  it('link policy: rendered link has rel noopener noreferrer and referrerPolicy no-referrer', () => {
    render(<ExternalLink href="https://shop.example.com/gloves?id=1">Gloves</ExternalLink>)
    const link = screen.getByRole('link', { name: /Gloves/ })
    expect(link).toHaveAttribute('href', 'https://shop.example.com/gloves?id=1')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveAttribute('referrerpolicy', 'no-referrer')
  })

  it('shows the domain next to the text', () => {
    render(<ExternalLink href="https://shop.example.com/gloves">Gloves</ExternalLink>)
    expect(screen.getByRole('link')).toHaveTextContent('Gloves(shop.example.com)')
  })

  it.each(['http://shop.example.com/', 'javascript:alert(1)', '//evil.example/x'])(
    'non-https link %s becomes text',
    (href) => {
      render(<ExternalLink href={href}>Gloves</ExternalLink>)
      expect(screen.queryByRole('link')).not.toBeInTheDocument()
      expect(screen.getByText('Gloves')).toBeInTheDocument()
    }
  )
})
