import { render, screen, fireEvent, within } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import AssistantParts from './AssistantParts'
import type { Part } from '../types'

function activity(index: number, label: string, status: 'running' | 'done' | 'error'): Part {
  return { id: `p${index}`, index, type: 'activity', tool: 'web_search', label, status }
}

describe('AssistantParts', () => {
  it('renders parts in order: activity row before the answer balloon', () => {
    render(
      <AssistantParts
        parts={[
          activity(0, 'Searched the web', 'done'),
          { id: 'p1', index: 1, type: 'text', text: 'The answer' },
        ]}
      />
    )
    const row = screen.getByTestId('activity-row')
    const balloon = screen.getByTestId('message-balloon-assistant')
    expect(row).toHaveTextContent('Searched the web')
    expect(balloon).toHaveTextContent('The answer')
    expect(row.compareDocumentPosition(balloon) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows a running activity with its label and a busy marker', () => {
    render(<AssistantParts parts={[activity(0, 'Searching the web', 'running')]} />)
    const row = screen.getByTestId('activity-row')
    expect(row).toHaveTextContent('Searching the web…')
    expect(row).toHaveAttribute('aria-busy', 'true')
  })

  it('marks a failed activity', () => {
    render(<AssistantParts parts={[activity(0, 'Fetched Anthropic news', 'error')]} />)
    expect(screen.getByTestId('activity-row')).toHaveAttribute('data-status', 'error')
  })

  it('collapses consecutive finished activities into one expandable line', () => {
    render(
      <AssistantParts
        parts={[
          activity(0, 'Searched the web', 'done'),
          activity(1, 'Fetched Hacker News front page', 'done'),
          { id: 'p2', index: 2, type: 'text', text: 'Answer' },
        ]}
      />
    )
    const toggle = screen.getByRole('button', { name: 'Used 2 tools' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Searched the web')).not.toBeInTheDocument()
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Searched the web')).toBeInTheDocument()
    expect(screen.getByText('Fetched Hacker News front page')).toBeInTheDocument()
  })

  it('shows the running activity of a group while it is still working', () => {
    render(
      <AssistantParts
        parts={[
          activity(0, 'Searched the web', 'done'),
          activity(1, 'Fetching Hacker News front page', 'running'),
        ]}
      />
    )
    expect(screen.getByTestId('activity-row')).toHaveTextContent('Fetching Hacker News front page…')
    expect(screen.queryByRole('button', { name: /Used/ })).not.toBeInTheDocument()
  })

  it('renders a notice as its own row outside the answer balloon', () => {
    render(
      <AssistantParts
        parts={[
          { id: 'p0', index: 0, type: 'text', text: 'Partial' },
          { id: 'p1', index: 1, type: 'notice', kind: 'truncated', text: '⚠️ Response truncated' },
        ]}
      />
    )
    const notice = screen.getByTestId('notice')
    expect(notice).toHaveTextContent('⚠️ Response truncated')
    expect(
      within(screen.getByTestId('message-balloon-assistant')).queryByText('⚠️ Response truncated')
    ).not.toBeInTheDocument()
  })

  it('renders separate text parts as separate balloons', () => {
    render(
      <AssistantParts
        parts={[
          { id: 'p0', index: 0, type: 'text', text: 'Before' },
          activity(1, 'Searched the web', 'done'),
          { id: 'p2', index: 2, type: 'text', text: 'After' },
        ]}
      />
    )
    expect(screen.getAllByTestId('message-balloon-assistant')).toHaveLength(2)
  })
})

describe('AssistantParts limit notices', () => {
  it('renders step limit and deadline notices as notice rows', () => {
    render(
      <AssistantParts
        parts={[
          { id: 'p0', index: 0, type: 'text', text: 'Partial' },
          {
            id: 'p1',
            index: 1,
            type: 'notice',
            kind: 'step_limit',
            text: '⚠️ Stopped after 5 tool steps.',
          },
          { id: 'p2', index: 2, type: 'notice', kind: 'deadline', text: '⚠️ Stopped after 90 s.' },
        ]}
      />
    )
    expect(screen.getAllByTestId('notice').map((n) => n.textContent)).toEqual([
      '⚠️ Stopped after 5 tool steps.',
      '⚠️ Stopped after 90 s.',
    ])
  })
})

describe('AssistantParts reasoning', () => {
  it('shows a collapsed "Thought for Ns" that expands to the summary', () => {
    render(
      <AssistantParts
        parts={[
          {
            id: 'p0',
            index: 0,
            type: 'reasoning',
            summary: '**Comparing cities** I looked at rents.',
            durationMs: 3400,
          },
          { id: 'p1', index: 1, type: 'text', text: 'Answer' },
        ]}
      />
    )
    const toggle = screen.getByRole('button', { name: 'Thought for 3s' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(/I looked at rents/)).not.toBeInTheDocument()
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(/I looked at rents/)).toBeInTheDocument()
    expect(screen.getByText('Comparing cities').tagName).toBe('STRONG')
  })

  it('shows "Thinking…" with the latest heading while the summary streams', () => {
    render(
      <AssistantParts
        parts={[
          {
            id: 'p0',
            index: 0,
            type: 'reasoning',
            summary: '**Planning** first. **Checking sources** then more',
          },
        ]}
      />
    )
    const row = screen.getByTestId('reasoning-row')
    expect(row).toHaveTextContent('Thinking… Checking sources')
    expect(row).toHaveAttribute('aria-busy', 'true')
  })

  it('is not expandable when the summary is empty', () => {
    render(
      <AssistantParts
        parts={[{ id: 'p0', index: 0, type: 'reasoning', summary: '', durationMs: 1500 }]}
      />
    )
    expect(screen.getByTestId('reasoning-row')).toHaveTextContent('Thought for 2s')
    expect(screen.queryByRole('button', { name: /Thought for/ })).not.toBeInTheDocument()
  })
})

describe('AssistantParts sources', () => {
  const sources = {
    id: 'p1',
    index: 1,
    type: 'sources' as const,
    queries: ['tokyo rent'],
    sources: [
      { title: 'Rent report 2026', url: 'https://example.com/a', domain: 'example.com' },
      { title: 'news.example', url: 'https://news.example/b' },
    ],
  }

  it('shows source chips with title and domain that open in a new tab', () => {
    render(<AssistantParts parts={[sources]} />)
    const links = screen.getAllByRole('link')
    expect(links).toHaveLength(2)
    expect(links[0]).toHaveAttribute('href', 'https://example.com/a')
    expect(links[0]).toHaveAttribute('target', '_blank')
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer')
    expect(links[0]).toHaveTextContent('Rent report 2026')
    expect(links[0]).toHaveTextContent('example.com')
    expect(links[1]).toHaveTextContent('news.example')
    expect(
      screen.queryByRole('region', { name: 'Google Search Suggestions' })
    ).not.toBeInTheDocument()
  })

  it('renders the Search Suggestions inline in a shadow root, without an iframe or scripts', () => {
    render(
      <AssistantParts
        parts={[
          {
            ...sources,
            attribution: {
              provider: 'google',
              html:
                '<style>.chip{color:red}</style><a class="chip" href="https://www.google.com/search?q=rent">Rent</a>' +
                '<script>alert(1)</script>',
            },
          },
        ]}
      />
    )
    const widget = screen.getByRole('region', { name: 'Google Search Suggestions' })
    expect(document.querySelector('iframe')).toBeNull()
    expect(widget.childNodes).toHaveLength(0)
    const root = widget.shadowRoot
    expect(root?.querySelector('style')?.textContent).toBe('.chip{color:red}')
    expect(root?.querySelector('script')).toBeNull()
    const chip = root?.querySelector('a')
    expect(chip?.getAttribute('href')).toBe('https://www.google.com/search?q=rent')
    expect(chip?.getAttribute('target')).toBe('_blank')
    expect(chip?.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('spans the full width of the grounded answer', () => {
    render(
      <AssistantParts
        parts={[{ ...sources, attribution: { provider: 'google', html: '<div>Rent</div>' } }]}
      />
    )
    expect(screen.getByRole('region', { name: 'Google Search Suggestions' })).toHaveClass(
      'block',
      'w-full'
    )
  })
})

describe('AssistantParts forward compatibility', () => {
  it('renders the fallback text of a part type it does not know', () => {
    const parts: Part[] = JSON.parse(
      JSON.stringify([
        { id: 'p0', index: 0, type: 'text', text: 'Before' },
        { id: 'p1', index: 1, type: 'map', fallbackText: '**Fallback** for a map' },
      ])
    )
    render(<AssistantParts parts={parts} />)
    expect(screen.getByTestId('part-fallback')).toHaveTextContent('Fallback for a map')
  })
})

describe('AssistantParts width', () => {
  it('fills the message width when it holds a table or chart, so the card can use it', () => {
    const { container, rerender } = render(
      <AssistantParts parts={[{ id: 'p0', index: 0, type: 'text', text: 'Hi' }]} />
    )
    expect(container.firstChild).not.toHaveClass('w-full')
    rerender(
      <AssistantParts
        parts={[
          {
            id: 'p0',
            index: 0,
            type: 'ui',
            component: 'line_chart',
            version: 1,
            props: {},
            fallbackText: '| a |',
          },
        ]}
      />
    )
    expect(container.firstChild).toHaveClass('w-full')
  })
})
