import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import MessageList from './MessageList'
import type { Message } from '../types'

vi.mock('./genui/OpenUiPartView', () => ({
  default: ({ messageId, part }: { messageId: string; part: { fallbackText: string } }) => (
    <div data-testid="openui-view">{`${messageId}: ${part.fallbackText}`}</div>
  ),
}))

const message: Message = {
  id: 'a7',
  role: 'assistant',
  content: 'Here is a card.',
  createdAt: new Date().toISOString(),
  parts: [
    { id: 'p0', index: 0, type: 'text', text: 'Here is a card.' },
    {
      id: 'p1',
      index: 1,
      type: 'ui',
      component: 'openui',
      version: 1,
      props: { source: 'root = Card([])' },
      fallbackText: 'Card summary',
    },
  ],
}

describe('MessageList with an OpenUI part', () => {
  it('renders the part with the OpenUI view and its message id', async () => {
    render(<MessageList messages={[message]} />)
    expect(await screen.findByTestId('openui-view')).toHaveTextContent('a7: Card summary')
    expect(screen.queryByTestId('stale-chunk-card')).toBeNull()
  })
})
