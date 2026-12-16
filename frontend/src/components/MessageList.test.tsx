import { render, screen, fireEvent, within } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import MessageList from './MessageList'
import type { Message, Part } from '../types'

let nextId = 0

function msg(role: 'user' | 'assistant', content: string, suggestions?: string[]): Message {
  nextId += 1
  return { id: `m${nextId}`, role, content, createdAt: new Date().toISOString(), suggestions }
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

  it('distinguishes user and assistant balloons via data-testid', () => {
    render(<MessageList messages={[msg('user', 'hi'), msg('assistant', 'hello')]} />)
    expect(screen.getByTestId('message-balloon-user')).toHaveTextContent('hi')
    expect(screen.getByTestId('message-balloon-assistant')).toHaveTextContent('hello')
  })
})

describe('MessageList empty stored replies', () => {
  it('renders no bubble or copy button for an empty interrupted or failed reply', () => {
    render(
      <MessageList
        messages={[
          { id: 'user:First', role: 'user', content: 'First', createdAt: '' },
          {
            id: 'assistant:interrupted',
            role: 'assistant',
            content: '',
            createdAt: '',
            status: 'interrupted',
            parts: [],
          },
          { id: 'user:Second', role: 'user', content: 'Second', createdAt: '' },
          {
            id: 'assistant:error',
            role: 'assistant',
            content: '',
            createdAt: '',
            status: 'error',
            parts: [],
          },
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
            id: 'reply',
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

  it('gives a message with a table the full width', async () => {
    const message: Message = {
      id: 'reply',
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
      id: 'reply',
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

describe('MessageList thinking indicator', () => {
  const user: Message = {
    id: 'user:Explain-what-cpu-is',
    role: 'user',
    content: 'Explain what cpu is',
    createdAt: '',
  }
  const reply = (parts?: Message['parts'], content = ''): Message => ({
    id: 'reply',
    role: 'assistant',
    content,
    createdAt: '',
    ...(parts && { parts }),
  })

  it('shows Thinking… as a status while the streaming reply is still empty', () => {
    render(<MessageList messages={[user, reply()]} streaming />)
    expect(screen.getByRole('status')).toHaveTextContent('Thinking…')
    expect(screen.queryByTestId('message-balloon-assistant')).toBeNull()
    expect(screen.queryByTitle('Copy answer')).toBeNull()
  })

  it('labels the indicator with the current step when the server sends one', () => {
    render(
      <MessageList messages={[user, reply()]} streaming currentStep="Fetching your mistakes..." />
    )
    expect(screen.getByRole('status')).toHaveTextContent('Fetching your mistakes...')
  })

  it('keeps showing while the reply only has parts that render nothing', () => {
    render(
      <MessageList
        messages={[user, reply([{ id: 'p0', index: 0, type: 'text', text: '' }])]}
        streaming
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent('Thinking…')
  })

  it('hides once the first text arrives', () => {
    render(
      <MessageList
        messages={[user, reply([{ id: 'p0', index: 0, type: 'text', text: 'A CPU' }], 'A CPU')]}
        streaming
      />
    )
    expect(screen.queryByRole('status')).toBeNull()
  })

  const thought = (index: number, summary: string, durationMs?: number) => ({
    id: `p${index}`,
    index,
    type: 'reasoning' as const,
    summary,
    ...(durationMs !== undefined && { durationMs }),
  })
  const precedes = (a: Element, b: Element) =>
    (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

  it('keeps the bubble with the reasoning inside while the first step thinks', () => {
    render(
      <MessageList
        messages={[user, reply([thought(0, '**Reading** I check the ask')])]}
        streaming
      />
    )
    expect(screen.getByRole('status')).toHaveTextContent(/^Thinking…$/)
    const inside = within(screen.getByTestId('thinking-indicator'))
    expect(inside.getByTestId('thinking-reasoning')).toHaveTextContent('Reading')
    expect(inside.getByTestId('thinking-tail')).toHaveTextContent('I check the ask')
    expect(screen.queryByTestId('reasoning-row')).toBeNull()
  })

  it('keeps the bubble after the reasoning ends until the answer starts', () => {
    render(<MessageList messages={[user, reply([thought(0, '**Reading**', 3000)])]} streaming />)
    expect(screen.getByRole('status')).toHaveTextContent('Thinking…')
    expect(screen.getByTestId('thinking-reasoning')).toHaveTextContent('Reading')
    expect(screen.queryByTestId('reasoning-row')).toBeNull()
  })

  it('replaces the bubble with the Thought row once the answer starts', () => {
    render(
      <MessageList
        messages={[
          user,
          reply(
            [thought(0, '**Reading**', 3000), { id: 'p1', index: 1, type: 'text', text: 'A' }],
            'A'
          ),
        ]}
        streaming
      />
    )
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByTestId('thinking-indicator')).toBeNull()
    expect(screen.getByTestId('reasoning-row')).toHaveTextContent('Thought for 3s')
  })

  it("shows a later step's reasoning in the bubble below the earlier answer", () => {
    render(
      <MessageList
        messages={[
          user,
          reply(
            [
              thought(0, '**Plan**', 4000),
              { id: 'p1', index: 1, type: 'text', text: 'Here.' },
              thought(2, '**Close** finishing'),
            ],
            'Here.'
          ),
        ]}
        streaming
      />
    )
    const rows = screen.getAllByTestId('reasoning-row')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('Thought for 4s')
    const answer = screen.getByTestId('message-balloon-assistant')
    const bubble = screen.getByTestId('thinking-indicator')
    expect(within(bubble).getByTestId('thinking-reasoning')).toHaveTextContent('Close')
    expect(within(bubble).queryByText(/Plan/)).toBeNull()
    expect(precedes(rows[0], answer)).toBe(true)
    expect(precedes(answer, bubble)).toBe(true)
  })

  it('renders the same parts as before when not streaming', () => {
    render(
      <MessageList
        messages={[
          user,
          reply(
            [
              thought(0, '**Plan**', 4000),
              { id: 'p1', index: 1, type: 'text', text: 'Here.' },
              thought(2, '**Close**', 1000),
            ],
            'Here.'
          ),
        ]}
      />
    )
    expect(screen.queryByTestId('thinking-indicator')).toBeNull()
    const rows = screen.getAllByTestId('reasoning-row')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('Thought for 5s')
  })

  it('gives way to a running activity row and comes back below it when the tool is done', () => {
    const activity = (status: 'running' | 'done') =>
      reply([
        {
          id: 'p0',
          index: 0,
          type: 'activity',
          tool: 'web_search',
          label: status === 'running' ? 'Searching the web' : 'Searched the web',
          status,
        },
      ])
    const { rerender } = render(<MessageList messages={[user, activity('running')]} streaming />)
    expect(screen.queryByRole('status')).toBeNull()
    rerender(<MessageList messages={[user, activity('done')]} streaming />)
    const row = screen.getByTestId('activity-row')
    const status = screen.getByRole('status')
    expect(row.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('is not shown when the reply is not streaming', () => {
    render(<MessageList messages={[user, reply()]} currentStep="Analyzing your message..." />)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('is only shown for the last assistant message', () => {
    render(
      <MessageList
        messages={[user, reply(undefined, 'First'), { ...user, content: 'More' }, reply()]}
        streaming
      />
    )
    expect(screen.getAllByRole('status')).toHaveLength(1)
  })
})

describe('MessageList copy feedback', () => {
  it('does not show Copied! on another conversation message at the same position', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const first: Message[] = [
      { id: 'a-u', role: 'user', content: 'Q1', createdAt: '' },
      { id: 'a-a', role: 'assistant', content: 'Answer one', createdAt: '' },
    ]
    const second: Message[] = [
      { id: 'b-u', role: 'user', content: 'Q2', createdAt: '' },
      { id: 'b-a', role: 'assistant', content: 'Answer two', createdAt: '' },
    ]
    const { rerender } = render(<MessageList messages={first} />)
    fireEvent.click(screen.getByTitle('Copy answer'))
    expect(await screen.findByText('Copied!')).toBeInTheDocument()

    rerender(<MessageList messages={second} />)
    expect(screen.queryByText('Copied!')).not.toBeInTheDocument()
  })
})

describe('MessageList follow-up thinking', () => {
  const ask: Message = { id: 'u1', role: 'user', content: 'Show the flow', createdAt: '' }
  const followUp: Message = { id: 'u2', role: 'user', content: 'What changed?', createdAt: '' }
  const text = (index: number, value: string): Part => ({
    id: `p${index}`,
    index,
    type: 'text',
    text: value,
  })
  const table: Part = {
    id: 'p1',
    index: 1,
    type: 'ui',
    component: 'table',
    version: 1,
    props: {
      title: 'Rents',
      columns: [{ label: 'City', align: null, format: null }],
      rows: [{ cells: ['Tokyo'] }],
      caption: null,
    },
    fallbackText: '| City |',
  }
  const sources = (index: number): Part => ({
    id: `p${index}`,
    index,
    type: 'sources',
    sources: [{ title: 'Rent report', url: 'https://example.com/a' }],
    attribution: { provider: 'google', html: '<a href="https://www.google.com/">Rent</a>' },
  })
  const thought = (index: number, summary: string, durationMs?: number): Part => ({
    id: `n${index}`,
    index,
    type: 'reasoning',
    summary,
    ...(durationMs !== undefined && { durationMs }),
  })
  const previous = (parts: Part[] | undefined, content: string): Message => ({
    id: 'a1',
    role: 'assistant',
    content,
    createdAt: '',
    ...(parts && { parts }),
  })
  const tableReply = previous([text(0, 'Here are the rents.'), table, text(2, 'Tokyo leads.')], 'x')
  const next = (parts?: Part[], content = ''): Message => ({
    id: 'a2',
    role: 'assistant',
    content,
    createdAt: '',
    ...(parts && { parts }),
  })
  const precedes = (a: Element, b: Element) =>
    (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  const followUpBalloon = () =>
    screen.getAllByTestId('message-balloon-user').find((b) => b.textContent === 'What changed?')!

  it("shows the follow-up's Thinking inside the previous reply's last balloon", () => {
    render(<MessageList messages={[ask, tableReply, followUp, next()]} streaming />)
    const indicators = screen.getAllByTestId('thinking-indicator')
    expect(indicators).toHaveLength(1)
    const balloons = screen.getAllByTestId('message-balloon-assistant')
    expect(balloons[balloons.length - 1]).toContainElement(indicators[0])
    expect(within(indicators[0]).getByRole('status')).toHaveTextContent(/^Thinking…$/)
    expect(precedes(indicators[0], followUpBalloon())).toBe(true)
  })

  it('shows the streamed reasoning title and tail there', () => {
    render(
      <MessageList
        messages={[ask, tableReply, followUp, next([thought(0, '**Reading** I check')])]}
        streaming
      />
    )
    const balloon = screen.getByTestId('message-balloon-assistant')
    expect(within(balloon).getByTestId('thinking-title')).toHaveTextContent('Reading')
    expect(within(balloon).getByTestId('thinking-tail')).toHaveTextContent('I check')
    expect(screen.queryByTestId('reasoning-row')).toBeNull()
  })

  it('leaves the previous balloon when the answer starts', () => {
    render(
      <MessageList
        messages={[
          ask,
          tableReply,
          followUp,
          next([thought(0, '**Reading**', 2000), text(1, 'Hi there')], 'Hi there'),
        ]}
        streaming
      />
    )
    expect(screen.queryByTestId('thinking-indicator')).toBeNull()
    const row = screen.getByTestId('reasoning-row')
    expect(row).toHaveTextContent('Thought for 2s')
    expect(precedes(followUpBalloon(), row)).toBe(true)
  })

  it('keeps the section in the previous balloon across a finished activity', () => {
    const done: Part = {
      id: 'n1',
      index: 1,
      type: 'activity',
      tool: 'web_search',
      label: 'Searched the web',
      status: 'done',
    }
    render(
      <MessageList
        messages={[ask, tableReply, followUp, next([thought(0, '**Reading**', 1000), done])]}
        streaming
      />
    )
    const balloon = screen.getByTestId('message-balloon-assistant')
    expect(balloon).toContainElement(screen.getByTestId('thinking-indicator'))
    expect(precedes(followUpBalloon(), screen.getByTestId('activity-row'))).toBe(true)
  })

  it('keeps the standalone bubble on the first turn', () => {
    render(<MessageList messages={[followUp, next()]} streaming />)
    const indicator = screen.getByTestId('thinking-indicator')
    expect(indicator).toHaveClass('bg-gray-200')
    expect(precedes(followUpBalloon(), indicator)).toBe(true)
  })

  it('keeps the standalone bubble when the previous reply ends with sources', () => {
    const grounded = previous([text(0, 'Rents rose.'), sources(1)], 'Rents rose.')
    render(<MessageList messages={[ask, grounded, followUp, next()]} streaming />)
    const indicator = screen.getByTestId('thinking-indicator')
    expect(screen.getByTestId('message-balloon-assistant')).not.toContainElement(indicator)
    expect(precedes(followUpBalloon(), indicator)).toBe(true)
  })

  it('hosts the section in the bubble after the sources', () => {
    const grounded = previous(
      [text(0, 'Rents rose.'), sources(1), text(2, 'Tokyo rose fastest.')],
      'x'
    )
    render(<MessageList messages={[ask, grounded, followUp, next()]} streaming />)
    const [before, after] = screen.getAllByTestId('message-balloon-assistant')
    const indicator = screen.getByTestId('thinking-indicator')
    expect(before).not.toContainElement(indicator)
    expect(after).toContainElement(indicator)
  })

  it('hosts the section in a plain-text previous balloon', () => {
    render(
      <MessageList messages={[ask, previous(undefined, 'Hello'), followUp, next()]} streaming />
    )
    const balloon = screen.getByTestId('message-balloon-assistant')
    expect(balloon).toHaveTextContent('Hello')
    expect(balloon).toContainElement(screen.getByTestId('thinking-indicator'))
  })

  it('keeps the standalone bubble when the previous reply has no balloon', () => {
    render(<MessageList messages={[ask, previous(undefined, ''), followUp, next()]} streaming />)
    const indicator = screen.getByTestId('thinking-indicator')
    expect(precedes(followUpBalloon(), indicator)).toBe(true)
  })

  it('renders history unchanged and never writes the new turn into the previous message', () => {
    const waiting = [ask, tableReply, followUp, next([thought(0, '**Reading**')])]
    const snapshot = structuredClone(waiting)
    const { rerender, container } = render(<MessageList messages={waiting} streaming />)
    expect(waiting).toEqual(snapshot)
    const done = [ask, tableReply, followUp, next([text(0, 'Done')], 'Done')]
    rerender(<MessageList messages={done} />)
    const after = container.innerHTML
    const fresh = render(<MessageList messages={done} />)
    expect(screen.queryAllByTestId('thinking-indicator')).toHaveLength(0)
    expect(fresh.container.innerHTML).toBe(after)
  })
})
