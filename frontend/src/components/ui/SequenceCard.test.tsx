import { render, screen, fireEvent, within } from '@testing-library/react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import UiPartView from './UiPartView'
import type { UiPart } from '../../types'
import { sequenceMermaid } from '@shared-ui/catalog'
import type { SequenceProps } from '@shared-ui/catalog'

const login: SequenceProps = {
  title: 'Sign-in',
  participants: [
    { id: 'app', label: 'App' },
    { id: 'idp', label: 'Google' },
  ],
  messages: [
    { from: 'app', to: 'idp', label: 'redirect', style: 'call' },
    { from: 'idp', to: 'idp', label: 'check consent', style: null },
    { from: 'idp', to: 'app', label: 'ID token', style: 'reply' },
    { from: 'app', to: 'idp', label: 'tokens expire in 1 h', style: 'note' },
  ],
  caption: 'OpenID Connect sign-in.',
}

function part(props: unknown, overrides: Partial<UiPart> = {}): UiPart {
  return {
    id: 'p0',
    index: 0,
    type: 'ui',
    component: 'sequence_diagram',
    version: 1,
    props,
    fallbackText: '1. Fallback outline',
    ...overrides,
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('SequenceCard', () => {
  it('draws one lane per participant and one row per message, named by its title', () => {
    render(<UiPartView part={part(login)} />)
    const image = screen.getByRole('img', { name: 'Sequence diagram: Sign-in' })
    expect([...image.querySelectorAll('[data-participant]')].map((n) => n.textContent)).toEqual([
      'App',
      'Google',
    ])
    const rows = [...image.querySelectorAll('[data-message]')]
    expect(rows.map((r) => r.getAttribute('data-message'))).toEqual([
      'arrow',
      'self',
      'arrow',
      'note',
    ])
    expect(rows[2].querySelector('path')?.getAttribute('stroke-dasharray')).toBe('5 3')
    expect(rows[0].querySelector('path')?.getAttribute('stroke-dasharray')).toBeNull()
    expect(within(image).getByText('ID token')).toBeInTheDocument()
    expect(screen.getByText('OpenID Connect sign-in.')).toBeVisible()
  })

  it('redraws from the new props when the same card instance gets another sequence', () => {
    const other: SequenceProps = {
      title: 'Webhook',
      participants: [
        { id: 'stripe', label: 'Stripe' },
        { id: 'server', label: 'Server' },
        { id: 'queue', label: 'Queue' },
      ],
      messages: [
        { from: 'stripe', to: 'server', label: 'event', style: 'call' },
        { from: 'server', to: 'queue', label: 'enqueue', style: 'call' },
      ],
      caption: null,
    }
    const { rerender } = render(<UiPartView part={part(login)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show as list' }))
    rerender(<UiPartView part={part(other)} />)
    const image = screen.getByRole('img', { name: 'Sequence diagram: Webhook' })
    expect([...image.querySelectorAll('[data-participant]')].map((n) => n.textContent)).toEqual([
      'Stripe',
      'Server',
      'Queue',
    ])
    expect(image.querySelectorAll('[data-message]')).toHaveLength(2)
    expect(
      within(screen.getByTestId('diagram-list')).getByText('Server → Queue: enqueue')
    ).toBeInTheDocument()
    expect(screen.queryByText('Sign-in')).not.toBeInTheDocument()
  })

  it('shows the messages as a list and copies them as Mermaid', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<UiPartView part={part(login)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Show as list' }))
    expect(
      within(screen.getByTestId('diagram-list')).getByText('App → Google: redirect')
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Copy as Mermaid' }))
    expect(writeText).toHaveBeenCalledWith(sequenceMermaid(login))
    expect(await screen.findByRole('button', { name: 'Copied!' })).toBeInTheDocument()
  })

  it('renders labels as plain text', () => {
    const messages = [{ ...login.messages[0], label: '<b>redirect</b>' }]
    const { container } = render(<UiPartView part={part({ ...login, messages })} />)
    expect(screen.getByText('<b>redirect</b>')).toBeInTheDocument()
    expect(container.querySelector('b')).toBeNull()
  })

  it('never scales text below its own size: no shrinking, and every font is at least 11 px', () => {
    render(<UiPartView part={part(login)} />)
    const image = screen.getByRole('img', { name: 'Sequence diagram: Sign-in' })
    const width = Number(image.getAttribute('viewBox')!.split(' ')[2])
    expect(image.style.width).toBe(`${width}px`)
    expect(image.style.minWidth).toBe(`${width}px`)
    const sizes = [...image.querySelectorAll('text')].map((t) =>
      Number(t.getAttribute('font-size'))
    )
    expect(sizes.length).toBeGreaterThan(0)
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(11)
  })

  it.each([
    [
      'invalid props',
      part({ ...login, messages: [{ from: 'app', to: 'db', label: 'x', style: null }] }),
    ],
    ['a newer version', part(login, { version: 2 })],
  ])('renders the fallback text for %s', (_, uiPart) => {
    render(<UiPartView part={uiPart} />)
    expect(screen.getByTestId('ui-fallback')).toHaveTextContent('Fallback outline')
    expect(screen.queryByTestId('sequence-card')).not.toBeInTheDocument()
  })
})
