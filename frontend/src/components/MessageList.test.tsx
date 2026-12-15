import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import MessageList from './MessageList'
import type { Message } from '../types'

function msg(role: 'user' | 'assistant', content: string, suggestions?: string[]): Message {
  return { role, content, createdAt: new Date().toISOString(), suggestions }
}

describe('MessageList', () => {
  it('renders markdown for assistant messages', () => {
    render(<MessageList messages={[msg('assistant', '**bold**')]} />)
    expect(screen.getByText('bold').tagName).toBe('STRONG')
  })

  it('does not render markdown for user messages', () => {
    render(<MessageList messages={[msg('user', '**bold**')]} />)
    expect(screen.queryByText('bold')).toBeNull()
    expect(screen.getByText('**bold**')).toBeInTheDocument()
  })

  it('renders suggestion buttons below an assistant message', () => {
    render(
      <MessageList
        messages={[msg('assistant', 'Choose one:', ['Yes', 'No'])]}
        onSuggestionClick={() => {}}
      />
    )
    expect(screen.getByText('Yes')).toBeInTheDocument()
    expect(screen.getByText('No')).toBeInTheDocument()
  })

  it('does not render suggestion buttons for messages without suggestions', () => {
    render(<MessageList messages={[msg('assistant', 'Hello')]} onSuggestionClick={() => {}} />)
    const buttons = screen.queryAllByRole('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0]).toHaveTextContent('Copy')
  })

  it('calls onSuggestionClick when an active button is clicked', () => {
    const onSuggestionClick = vi.fn()
    render(
      <MessageList
        messages={[msg('assistant', 'Choose:', ['Yes', 'No'])]}
        onSuggestionClick={onSuggestionClick}
      />
    )
    fireEvent.click(screen.getByText('Yes'))
    expect(onSuggestionClick).toHaveBeenCalledWith('Yes')
  })

  it('marks the matching button as selected when next message matches a suggestion', () => {
    render(
      <MessageList
        messages={[msg('assistant', 'Choose:', ['Yes', 'No']), msg('user', 'Yes')]}
        onSuggestionClick={() => {}}
      />
    )
    expect(screen.getByRole('button', { name: 'Yes' }).className).toContain('bg-[#0084ff]')
    expect(screen.getByText('No').closest('button')!.className).toContain('text-gray-400')
  })

  it('grays out all buttons when next user message does not match any suggestion', () => {
    render(
      <MessageList
        messages={[
          msg('assistant', 'Choose:', ['Yes', 'No']),
          msg('user', 'Something else entirely'),
        ]}
        onSuggestionClick={() => {}}
      />
    )
    expect(screen.getByText('Yes').closest('button')!.className).toContain('text-gray-400')
    expect(screen.getByText('No').closest('button')!.className).toContain('text-gray-400')
  })

  it('renders the current thinking step above the last assistant message when content is empty', () => {
    render(
      <MessageList messages={[msg('assistant', '')]} currentStep="Fetching your mistakes..." />
    )
    expect(screen.getByText('Fetching your mistakes...')).toBeInTheDocument()
  })

  it('does not render thinking step when assistant message has content', () => {
    render(
      <MessageList
        messages={[msg('assistant', 'Hello there')]}
        currentStep="Analyzing your message..."
      />
    )
    expect(screen.queryByText('Analyzing your message...')).toBeNull()
  })

  it('does not render a thinking step when currentStep is null', () => {
    render(<MessageList messages={[msg('assistant', 'Hello')]} currentStep={null} />)
    expect(screen.queryByText('Analyzing your message...')).toBeNull()
  })

  it('does not render a balloon when content is empty but currentStep is set', () => {
    render(
      <MessageList messages={[msg('assistant', '')]} currentStep="Analyzing your message..." />
    )
    expect(screen.getByText('Analyzing your message...')).toBeInTheDocument()
    expect(screen.queryByTestId('message-balloon-assistant')).toBeNull()
    expect(screen.queryByRole('button', { name: /copy/i })).toBeNull()
  })

  it('distinguishes user and assistant balloons via data-testid', () => {
    render(<MessageList messages={[msg('user', 'hi'), msg('assistant', 'hello')]} />)
    expect(screen.getByTestId('message-balloon-user')).toHaveTextContent('hi')
    expect(screen.getByTestId('message-balloon-assistant')).toHaveTextContent('hello')
  })

  it('renders the thinking step only above the last assistant message', () => {
    render(
      <MessageList
        messages={[msg('assistant', 'First reply'), msg('user', 'Follow up'), msg('assistant', '')]}
        currentStep="Analyzing your message..."
      />
    )
    expect(screen.getAllByText('Analyzing your message...')).toHaveLength(1)
  })
})

describe('MessageList empty stored replies', () => {
  it('renders no bubble or copy button for an empty interrupted or failed reply', () => {
    render(
      <MessageList
        messages={[
          { role: 'user', content: 'First', createdAt: '' },
          { role: 'assistant', content: '', createdAt: '', status: 'interrupted', parts: [] },
          { role: 'user', content: 'Second', createdAt: '' },
          { role: 'assistant', content: '', createdAt: '', status: 'error', parts: [] },
        ]}
      />
    )
    expect(screen.queryAllByTestId('message-balloon-assistant')).toHaveLength(0)
    expect(screen.queryByTitle('Copy answer')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('message-balloon-user')).toHaveLength(2)
  })
})

describe('MessageList with activity parts', () => {
  it('uses the parts view when a message has non-text parts', () => {
    render(
      <MessageList
        messages={[
          {
            role: 'assistant',
            content: 'Answer',
            createdAt: '',
            parts: [
              {
                id: 'p0',
                index: 0,
                type: 'activity',
                tool: 'web_search',
                label: 'Searched the web',
                status: 'done',
              },
              { id: 'p1', index: 1, type: 'text', text: 'Answer' },
            ],
          },
        ]}
      />
    )
    expect(screen.getByTestId('activity-row')).toHaveTextContent('Searched the web')
    expect(screen.getByTestId('message-balloon-assistant')).toHaveTextContent('Answer')
    expect(screen.getByTitle('Copy answer')).toBeInTheDocument()
  })

  it('hides the analysing line once the streaming message has a part', () => {
    render(
      <MessageList
        currentStep="Analyzing your message..."
        messages={[
          { role: 'user', content: 'Hi', createdAt: '' },
          {
            role: 'assistant',
            content: '',
            createdAt: '',
            parts: [
              {
                id: 'p0',
                index: 0,
                type: 'activity',
                tool: 'web_search',
                label: 'Searching the web',
                status: 'running',
              },
            ],
          },
        ]}
      />
    )
    expect(screen.queryByText('Analyzing your message...')).not.toBeInTheDocument()
    expect(screen.getByTestId('activity-row')).toHaveTextContent('Searching the web…')
  })
})

describe('MessageList ui parts', () => {
  it('gives a message with a table the full width', async () => {
    const message: Message = {
      role: 'assistant',
      content: 'Here:',
      createdAt: '2026-12-15T00:00:00Z',
      parts: [
        { id: 'p0', index: 0, type: 'text', text: 'Here:' },
        {
          id: 'p1',
          index: 1,
          type: 'ui',
          component: 'table',
          version: 1,
          props: {
            title: null,
            columns: [{ label: 'City', align: null, format: null }],
            rows: [{ cells: ['Tokyo'] }],
            caption: null,
          },
          fallbackText: '| City |',
        },
      ],
    }
    render(<MessageList messages={[message]} />)
    const card = await screen.findByTestId('table-card')
    expect(card.closest('.group')).toHaveClass('w-full')
    expect(card.closest('.group')).not.toHaveClass('max-w-[80%]')
  })
})

describe('MessageList forward compatibility', () => {
  it('shows the message content when a part of an unknown type has no fallback text', () => {
    const message: Message = {
      role: 'assistant',
      content: 'Whole answer as text',
      createdAt: '2026-12-15T00:00:00Z',
      parts: JSON.parse(
        JSON.stringify([
          { id: 'p0', index: 0, type: 'text', text: 'Part one' },
          { id: 'p1', index: 1, type: 'widget', data: {} },
        ])
      ),
    }
    render(<MessageList messages={[message]} />)
    expect(screen.getByTestId('message-balloon-assistant')).toHaveTextContent(
      'Whole answer as text'
    )
  })
})
