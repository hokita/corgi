import { act, render, screen, fireEvent, within } from '@testing-library/react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import MessageList from './MessageList'
import type { Message, Part } from '../types'

let nextId = 0

function msg(role: 'user' | 'assistant', content: string, suggestions?: string[]): Message {
  nextId += 1
  return { id: `m${nextId}`, role, content, createdAt: new Date().toISOString(), suggestions }
}

describe('MessageList', () => {
  it('heads the conversation with its title below 1024px', () => {
    render(<MessageList title="Rents in Tokyo" messages={[msg('user', 'Rents in Tokyo')]} />)
    const heading = screen.getByRole('heading', { level: 1, name: 'Rents in Tokyo' })
    expect(heading).toHaveClass('lg:hidden')
    expect(heading.parentElement?.firstElementChild).toBe(heading)
  })

  it('shows no title heading when the conversation has no title yet', () => {
    render(<MessageList title="" messages={[msg('user', 'Hello')]} />)
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument()
  })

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
    expect(screen.getByRole('button', { name: 'Yes' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'No' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: 'No' })).toBeDisabled()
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
    for (const name of ['Yes', 'No']) {
      expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false')
      expect(screen.getByRole('button', { name })).toBeDisabled()
    }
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

  it('assistant replies have no bubble background', async () => {
    render(
      <MessageList
        messages={[
          { id: 'a1', role: 'assistant', content: 'Plain answer', createdAt: '' },
          {
            id: 'a2',
            role: 'assistant',
            content: 'Part answer',
            createdAt: '',
            parts: [{ id: 'p0', index: 0, type: 'text', text: 'Part answer' }],
          },
        ]}
      />
    )
    const balloons = screen.getAllByTestId('message-balloon-assistant')
    expect(balloons).toHaveLength(2)
    for (const balloon of balloons) {
      expect(balloon.className).not.toMatch(/\bbg-/)
      expect(balloon.className).not.toMatch(/\brounded-/)
    }
  })

  it('a text reply spans the column like a reply with a card', () => {
    render(
      <MessageList messages={[{ id: 'a1', role: 'assistant', content: 'Short', createdAt: '' }]} />
    )
    expect(screen.getByTestId('message-balloon-assistant').closest('.group')).toHaveClass('w-full')
  })

  it('shows the user turn as a soft grey bubble with dark text', () => {
    render(<MessageList messages={[{ id: 'u1', role: 'user', content: 'Hi', createdAt: '' }]} />)
    expect(screen.getByTestId('message-balloon-user')).toHaveClass(
      'bg-gray-100',
      'text-gray-900',
      'rounded-container'
    )
  })

  it('keeps the thread in a 760px column inside the full-width scroll area', () => {
    render(<MessageList messages={[{ id: 'u1', role: 'user', content: 'Hi', createdAt: '' }]} />)
    const list = screen.getByTestId('message-list')
    const column = list.firstElementChild
    expect(column).toHaveClass('max-w-[760px]', 'mx-auto')
    expect(list).not.toHaveClass('max-w-[760px]')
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

  it('shows Thinking… as a status in a new balloon while the streaming reply is still empty', () => {
    render(<MessageList messages={[user, reply()]} streaming />)
    expect(screen.getByRole('status')).toHaveTextContent('Thinking…')
    expect(screen.getByTestId('message-balloon-assistant')).toContainElement(
      screen.getByTestId('thinking-indicator')
    )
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

  it('turns the balloon into the Thought row and the answer once the answer starts', () => {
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
    const balloon = screen.getByTestId('message-balloon-assistant')
    expect(within(balloon).getByTestId('reasoning-row')).toHaveTextContent('Thought for 3s')
    expect(within(balloon).getByTestId('assistant-text')).toHaveTextContent('A')
  })

  it("shows a later step's thinking at the bottom of the reply's balloon", () => {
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
    const balloon = screen.getByTestId('message-balloon-assistant')
    const answer = within(balloon).getByTestId('assistant-text')
    const section = screen.getByTestId('thinking-indicator')
    expect(within(section).getByTestId('thinking-reasoning')).toHaveTextContent('Close')
    expect(within(section).queryByText(/Plan/)).toBeNull()
    expect(balloon).toContainElement(rows[0])
    expect(balloon.lastElementChild).toBe(section)
    expect(precedes(rows[0], answer)).toBe(true)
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
    expect(screen.getByTestId('message-balloon-assistant')).toContainElement(status)
    expect(screen.getByTestId('message-balloon-assistant')).toContainElement(row)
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

describe('MessageList copy feedback timer', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('leaves no timer pending after it unmounts while Copied! shows', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const { unmount } = render(<MessageList messages={[msg('assistant', 'Answer')]} />)
    await act(async () => {
      fireEvent.click(screen.getByTitle('Copy answer'))
      await Promise.resolve()
    })
    expect(screen.getByText('Copied!')).toBeInTheDocument()
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('hides Copied! after two seconds', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<MessageList messages={[msg('assistant', 'Answer')]} />)
    await act(async () => {
      fireEvent.click(screen.getByTitle('Copy answer'))
      await Promise.resolve()
    })
    act(() => vi.advanceTimersByTime(2000))
    expect(screen.queryByText('Copied!')).not.toBeInTheDocument()
  })
})

describe('MessageList one balloon per reply', () => {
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

  const replyBalloons = () =>
    screen.getAllByTestId('message-balloon-assistant').filter((b) => precedes(followUpBalloon(), b))

  it('opens a new balloon below the follow-up', () => {
    render(<MessageList messages={[ask, tableReply, followUp, next()]} streaming />)
    const indicators = screen.getAllByTestId('thinking-indicator')
    expect(indicators).toHaveLength(1)
    expect(replyBalloons()).toHaveLength(1)
    expect(replyBalloons()[0]).toContainElement(indicators[0])
    expect(within(indicators[0]).getByRole('status')).toHaveTextContent(/^Thinking…$/)
    const earlier = screen.getAllByTestId('message-balloon-assistant')[0]
    expect(within(earlier).queryByTestId('thinking-indicator')).toBeNull()
  })

  it('shows the reasoning title and tail in that balloon', () => {
    render(
      <MessageList
        messages={[ask, tableReply, followUp, next([thought(0, '**Reading** I check')])]}
        streaming
      />
    )
    const balloon = replyBalloons()[0]
    expect(within(balloon).getByTestId('thinking-title')).toHaveTextContent('Reading')
    expect(within(balloon).getByTestId('thinking-tail')).toHaveTextContent('I check')
  })

  it('turns the same balloon into the Thought row and the answer', () => {
    render(
      <MessageList
        messages={[
          ask,
          tableReply,
          followUp,
          next([thought(0, '**Reading**', 2000), text(1, 'Hi')], 'Hi'),
        ]}
        streaming
      />
    )
    expect(screen.queryByTestId('thinking-indicator')).toBeNull()
    expect(replyBalloons()).toHaveLength(1)
    const balloon = replyBalloons()[0]
    const row = within(balloon).getByTestId('reasoning-row')
    expect(row).toHaveTextContent('Thought for 2s')
    expect(precedes(row, within(balloon).getByText('Hi'))).toBe(true)
  })

  it("shows a later step's thinking at the bottom of the balloon", () => {
    const activity: Part = {
      id: 'p2',
      index: 2,
      type: 'activity',
      tool: 'save_english_mistake',
      label: 'Saved a mistake',
      status: 'done',
    }
    render(
      <MessageList
        messages={[
          ask,
          tableReply,
          followUp,
          next(
            [thought(0, '**Plan**', 1000), text(1, 'First'), activity, thought(3, '**Close** x')],
            'First'
          ),
        ]}
        streaming
      />
    )
    const balloon = replyBalloons()[0]
    expect(replyBalloons()).toHaveLength(1)
    expect(within(balloon).getAllByTestId('reasoning-row')).toHaveLength(1)
    expect(within(balloon).getByTestId('activity-row')).toBeInTheDocument()
    expect(balloon.lastElementChild).toBe(screen.getByTestId('thinking-indicator'))
  })

  it('uses the same balloon on the first turn', () => {
    render(<MessageList messages={[ask, next([thought(0, '**Reading** x')])]} streaming />)
    const balloons = screen.getAllByTestId('message-balloon-assistant')
    expect(balloons).toHaveLength(1)
    expect(balloons[0]).toContainElement(screen.getByTestId('thinking-indicator'))
  })

  it('keeps the earlier grounded reply untouched and puts the thinking below the follow-up', () => {
    render(
      <MessageList
        messages={[ask, previous([text(0, 'Rents rose.'), sources(1)], 'x'), followUp, next()]}
        streaming
      />
    )
    expect(replyBalloons()[0]).toContainElement(screen.getByTestId('thinking-indicator'))
    expect(screen.getAllByTestId('message-balloon-assistant')).toHaveLength(2)
  })

  it('keeps a Thought-only balloon after a stop', () => {
    render(<MessageList messages={[ask, next([thought(0, '**Reading** x', 0)])]} />)
    const balloon = screen.getByTestId('message-balloon-assistant')
    expect(within(balloon).getByTestId('reasoning-row')).toHaveTextContent('Thought for 1s')
    expect(screen.queryByTestId('thinking-indicator')).toBeNull()
  })

  it('renders history the same as the finished live reply', () => {
    const live = [ask, tableReply, followUp, next([thought(0, '**Reading**')])]
    const snapshot = structuredClone(live)
    const { rerender, container } = render(<MessageList messages={live} streaming />)
    expect(live).toEqual(snapshot)
    const done = [
      ask,
      tableReply,
      followUp,
      next([thought(0, '**Reading**', 2000), text(1, 'Done')], 'Done'),
    ]
    rerender(<MessageList messages={done} />)
    const after = container.innerHTML
    const fresh = render(<MessageList messages={done} />)
    expect(fresh.container.innerHTML).toBe(after)
  })
})

describe('MessageList output mode badge', () => {
  const table: Part = {
    id: 'p1',
    index: 1,
    type: 'ui',
    component: 'table',
    version: 1,
    props: { title: null, columns: [], rows: [], caption: null },
    fallbackText: '| a |',
  }

  function assistant(extra: Partial<Message>): Message {
    return { ...msg('assistant', 'Here'), ...extra }
  }

  it('shows the badge inside a plain answer balloon for a non-default mode', () => {
    render(<MessageList messages={[assistant({ outputMode: 'openui' })]} />)
    const balloon = screen.getByTestId('message-balloon-assistant')
    expect(within(balloon).getByTestId('mode-badge')).toHaveTextContent('OpenUI Lang')
  })

  it('shows the badge at the end of the last balloon of a rich answer', () => {
    render(
      <MessageList
        messages={[
          assistant({
            outputMode: 'a2ui',
            parts: [{ id: 'p0', index: 0, type: 'text', text: 'Here' }, table],
          }),
        ]}
      />
    )
    const balloons = screen.getAllByTestId('message-balloon-assistant')
    const badge = within(balloons[balloons.length - 1]).getByTestId('mode-badge')
    expect(badge).toHaveTextContent('A2UI')
    expect(balloons[balloons.length - 1].lastElementChild).toBe(badge)
  })

  it('shows no badge for tools or a message without a mode', () => {
    render(
      <MessageList
        messages={[assistant({ outputMode: 'tools' }), assistant({}), msg('user', 'hi')]}
      />
    )
    expect(screen.queryByTestId('mode-badge')).not.toBeInTheDocument()
  })
})
