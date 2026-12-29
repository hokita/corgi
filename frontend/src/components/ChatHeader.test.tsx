import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import ChatHeader from './ChatHeader'

const LONG = 'How have one-bedroom rents changed in Tokyo, Osaka, Nagoya and Fukuoka since 2022?'

function renderHeader(overrides: Partial<Parameters<typeof ChatHeader>[0]> = {}) {
  const props = { title: LONG, onOpenMenu: vi.fn(), onNewChat: vi.fn(), busy: false, ...overrides }
  render(<ChatHeader {...props} />)
  return props
}

describe('ChatHeader', () => {
  it('header truncates a long title and exposes it in title', () => {
    renderHeader()
    const heading = screen.getByRole('heading', { name: LONG })
    expect(heading).toHaveClass('truncate')
    expect(heading).toHaveAttribute('title', LONG)
  })

  it('names the app in the banner below 1024px', () => {
    renderHeader()
    const name = within(screen.getByRole('banner')).getByText('corgi')
    expect(name.tagName).toBe('P')
    expect(name).toHaveClass('lg:hidden')
  })

  it('shows the chat title in the header only from 1024px', () => {
    renderHeader()
    expect(screen.getByRole('heading', { level: 1, name: LONG })).toHaveClass('hidden', 'lg:block')
  })

  it('shows no heading for a new chat', () => {
    renderHeader({ title: '' })
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
  })

  it('opens the conversation list and starts a new chat from the phone controls', () => {
    const { onOpenMenu, onNewChat } = renderHeader()
    fireEvent.click(screen.getByRole('button', { name: 'Open conversations' }))
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }))
    expect(onOpenMenu).toHaveBeenCalledTimes(1)
    expect(onNewChat).toHaveBeenCalledTimes(1)
  })

  it('hides the phone controls from 1024px', () => {
    renderHeader()
    expect(screen.getByRole('button', { name: 'Open conversations' })).toHaveClass('lg:hidden')
    expect(screen.getByRole('button', { name: 'New chat' })).toHaveClass('lg:hidden')
  })

  it('disables New chat while a reply streams', () => {
    renderHeader({ busy: true })
    expect(screen.getByRole('button', { name: 'New chat' })).toBeDisabled()
  })
})
