import { render, screen, fireEvent, within } from '@testing-library/react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import AssistantParts from './AssistantParts'
import type { Part } from '../types'

function activity(index: number, label: string, status: 'running' | 'done' | 'error'): Part {
  return { id: `p${index}`, index, type: 'activity', tool: 'web_search', label, status }
}

describe('AssistantParts', () => {
  it('renders parts in order inside one balloon: activity row before the answer', () => {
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
    const answer = screen.getByTestId('assistant-text')
    expect(row).toHaveTextContent('Searched the web')
    expect(answer).toHaveTextContent('The answer')
    expect(balloon).toContainElement(row)
    expect(balloon).toContainElement(answer)
    expect(row.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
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

  it('puts a notice inside the bubble, after the text', () => {
    render(
      <AssistantParts
        parts={[
          { id: 'p0', index: 0, type: 'text', text: 'Partial' },
          { id: 'p1', index: 1, type: 'notice', kind: 'truncated', text: 'Response truncated' },
        ]}
      />
    )
    const bubble = screen.getByTestId('message-balloon-assistant')
    const notice = within(bubble).getByTestId('notice')
    expect(notice).toHaveTextContent('Response truncated')
    expect(within(bubble).getByTestId('assistant-text')).toHaveTextContent('Partial')
  })

  it('marks a notice with the warning icon from the icon set, hidden from screen readers', () => {
    render(
      <AssistantParts
        parts={[
          { id: 'p0', index: 0, type: 'notice', kind: 'deadline', text: 'Stopped after 90 s.' },
        ]}
      />
    )
    const notice = screen.getByTestId('notice')
    const icon = notice.querySelector('svg[data-icon="triangle-exclamation"]')
    expect(icon).not.toBeNull()
    expect(icon).toHaveAttribute('aria-hidden', 'true')
    expect(notice).toHaveTextContent(/^Stopped after 90 s\.$/)
  })

  it('shows a notice stored with the old emoji prefix with the icon only', () => {
    render(
      <AssistantParts
        parts={[
          {
            id: 'p0',
            index: 0,
            type: 'notice',
            kind: 'step_limit',
            text: '⚠️ Stopped after 5 tool steps.',
          },
        ]}
      />
    )
    const notice = screen.getByTestId('notice')
    expect(notice).toHaveTextContent(/^Stopped after 5 tool steps\.$/)
    expect(notice.querySelectorAll('svg')).toHaveLength(1)
  })

  it('shows a notice text version under the notice, where only https links are clickable', () => {
    render(
      <AssistantParts
        parts={[
          {
            id: 'p0',
            index: 0,
            type: 'notice',
            kind: 'ui_fallback',
            text: "Couldn't show this as UI, so here is a text version.",
            source: 'root = Card([[[',
            fallbackText:
              'Ramen near **Shibuya**: see [Old](http://old.example.com/a), http://bare.example.com and [Docs](https://docs.example.com/a)',
          },
        ]}
      />
    )
    const notice = screen.getByTestId('notice')
    expect(notice).toHaveTextContent("Couldn't show this as UI, so here is a text version.")
    const version = screen.getByTestId('notice-text-version')
    expect(version).toHaveTextContent('Ramen near Shibuya')
    expect(version.querySelector('strong')).toHaveTextContent('Shibuya')
    expect(Array.from(version.querySelectorAll('a')).map((a) => a.getAttribute('href'))).toEqual([
      'https://docs.example.com/a',
    ])
    expect(screen.getByTestId('message-balloon-assistant')).not.toHaveTextContent('root = Card')
  })

  it('keeps text, an activity and text in one balloon', () => {
    render(
      <AssistantParts
        parts={[
          { id: 'p0', index: 0, type: 'text', text: 'Before' },
          activity(1, 'Searched the web', 'done'),
          { id: 'p2', index: 2, type: 'text', text: 'After' },
        ]}
      />
    )
    expect(screen.getAllByTestId('message-balloon-assistant')).toHaveLength(1)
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
            text: 'Stopped after 5 tool steps.',
          },
          { id: 'p2', index: 2, type: 'notice', kind: 'deadline', text: 'Stopped after 90 s.' },
        ]}
      />
    )
    expect(screen.getAllByTestId('notice').map((n) => n.textContent)).toEqual([
      'Stopped after 5 tool steps.',
      'Stopped after 90 s.',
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

  it('makes only https links clickable in the fallback text of an unknown part', () => {
    const parts: Part[] = JSON.parse(
      JSON.stringify([
        { id: 'p1', index: 1, type: 'map', fallbackText: '[Old](http://old.example.com/a)' },
      ])
    )
    render(<AssistantParts parts={parts} />)
    expect(screen.getByTestId('part-fallback')).toHaveTextContent('Old')
    expect(screen.getByTestId('part-fallback').querySelector('a')).toBeNull()
  })
})

describe('AssistantParts A2UI parts', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('renders an a2ui part as an A2UI surface when the A2UI catalog is on', async () => {
    vi.stubEnv('VITE_GENUI_A2UI_CATALOG', 'basic')
    const part: Part = {
      id: 'p1',
      index: 0,
      type: 'ui',
      component: 'a2ui',
      version: 1,
      props: {
        messages: [
          {
            version: '1.0',
            createSurface: {
              surfaceId: 'answer',
              catalogId: 'https://corgi-8732c.web.app/a2ui/catalog/v2.json',
              components: [{ id: 'root', component: 'Text', text: 'From the surface' }],
            },
          },
        ],
      },
      fallbackText: 'From the fallback',
    }
    render(<AssistantParts parts={[part]} />)
    expect(await screen.findByTestId('a2ui-surface')).toHaveTextContent('From the surface')
  })
})

describe('AssistantParts bubbles', () => {
  const table: Part = {
    id: 'p1',
    index: 1,
    type: 'ui',
    component: 'table',
    version: 1,
    props: {
      title: 'Rents',
      columns: [
        { label: 'City', align: null, format: null },
        { label: 'Rent', align: null, format: 'number' },
      ],
      rows: [{ cells: ['Tokyo', 152000] }],
      caption: null,
    },
    fallbackText: '| City | Rent |',
  }
  const chart: Part = {
    id: 'p2',
    index: 2,
    type: 'ui',
    component: 'line_chart',
    version: 1,
    props: {
      kind: 'line',
      title: 'Rent',
      x: { label: 'Year', type: 'time', values: [2025, 2026] },
      series: [{ label: 'Tokyo', values: [146000, 152000] }],
      yLabel: null,
      unit: null,
      stacked: null,
    },
    fallbackText: '| Year | Tokyo |',
  }
  const text = (index: number, value: string): Part => ({
    id: `p${index}`,
    index,
    type: 'text',
    text: value,
  })
  const precedes = (a: Node, b: Node) =>
    (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

  it('keeps text, a table and closing text in one bubble, in stream order', async () => {
    render(
      <AssistantParts
        parts={[text(0, 'Here are the rents.'), table, text(2, 'Tokyo is the most expensive.')]}
      />
    )
    const bubble = screen.getByTestId('message-balloon-assistant')
    const card = await within(bubble).findByTestId('table-card')
    const texts = within(bubble).getAllByTestId('assistant-text')
    expect(texts.map((t) => t.textContent)).toEqual([
      'Here are the rents.',
      'Tokyo is the most expensive.',
    ])
    expect(precedes(texts[0], card)).toBe(true)
    expect(precedes(card, texts[1])).toBe(true)
  })

  it('splits the bubble at a grounded sources part, keeping the chart after the sources', async () => {
    render(
      <AssistantParts
        parts={[
          text(0, 'Rents rose in both cities.'),
          {
            id: 'p1',
            index: 1,
            type: 'sources',
            sources: [{ title: 'Rent report', url: 'https://example.com/a' }],
            attribution: { provider: 'google', html: '<a href="https://www.google.com/">Rent</a>' },
          },
          chart,
          text(3, 'Tokyo rose fastest.'),
        ]}
      />
    )
    const bubbles = screen.getAllByTestId('message-balloon-assistant')
    expect(bubbles).toHaveLength(2)
    const sources = screen.getByTestId('sources')
    const suggestions = screen.getByRole('region', { name: 'Google Search Suggestions' })
    expect(precedes(bubbles[0], sources)).toBe(true)
    expect(precedes(suggestions, bubbles[1])).toBe(true)
    expect(bubbles[0]).toHaveTextContent('Rents rose in both cities.')
    expect(within(bubbles[0]).queryByTestId('chart-card')).not.toBeInTheDocument()
    const card = await within(bubbles[1]).findByTestId('chart-card')
    expect(precedes(card, within(bubbles[1]).getByTestId('assistant-text'))).toBe(true)
    expect(within(bubbles[1]).getByTestId('assistant-text')).toHaveTextContent(
      'Tokyo rose fastest.'
    )
  })

  it('keeps activity and reasoning rows inside the balloon, in stream order', () => {
    render(
      <AssistantParts
        parts={[
          text(0, 'Let me check.'),
          activity(1, 'Fetched your mistakes', 'done'),
          { id: 'p2', index: 2, type: 'reasoning', summary: '', durationMs: 1000 },
          text(3, 'Here is the answer.'),
        ]}
      />
    )
    const bubble = screen.getByTestId('message-balloon-assistant')
    const texts = within(bubble).getAllByTestId('assistant-text')
    expect(texts.map((t) => t.textContent)).toEqual(['Let me check.', 'Here is the answer.'])
    const row = within(bubble).getByTestId('activity-row')
    const thought = within(bubble).getByTestId('reasoning-row')
    expect(precedes(texts[0], row)).toBe(true)
    expect(precedes(row, thought)).toBe(true)
    expect(precedes(thought, texts[1])).toBe(true)
  })

  it('shows only the activity row in the balloon when the text parts are empty', () => {
    render(
      <AssistantParts
        parts={[text(0, ''), activity(1, 'Searched the web', 'done'), text(2, '  ')]}
      />
    )
    const bubble = screen.getByTestId('message-balloon-assistant')
    expect(within(bubble).getByTestId('activity-row')).toBeInTheDocument()
    expect(within(bubble).queryByTestId('assistant-text')).not.toBeInTheDocument()
  })

  it('renders nothing for a reply without parts', () => {
    const { container } = render(<AssistantParts parts={[]} />)
    expect(screen.queryByTestId('message-balloon-assistant')).not.toBeInTheDocument()
    expect(container.textContent).toBe('')
  })

  it('puts a reply that is only a table in one bubble', async () => {
    render(<AssistantParts parts={[table]} />)
    const bubble = screen.getByTestId('message-balloon-assistant')
    expect(await within(bubble).findByTestId('table-card')).toBeInTheDocument()
  })

  it('gives every balloon the full width, with or without a ui part', () => {
    render(
      <AssistantParts
        parts={[
          text(0, 'Intro'),
          {
            id: 'p1',
            index: 1,
            type: 'sources',
            sources: [{ title: 'Rent report', url: 'https://example.com/a' }],
          },
          chart,
          text(3, 'After'),
        ]}
      />
    )
    const [plain, wide] = screen.getAllByTestId('message-balloon-assistant')
    expect(plain).toHaveClass('w-full')
    expect(wide).toHaveClass('w-full')
  })

  it("renders an unknown part's fallback inside the bubble", () => {
    const parts: Part[] = JSON.parse(
      JSON.stringify([
        { id: 'p0', index: 0, type: 'text', text: 'Before' },
        { id: 'p1', index: 1, type: 'map', fallbackText: '**Fallback** for a map' },
      ])
    )
    render(<AssistantParts parts={parts} />)
    const bubble = screen.getByTestId('message-balloon-assistant')
    expect(within(bubble).getByTestId('part-fallback')).toHaveTextContent('Fallback for a map')
  })
})

describe('AssistantParts later-step reasoning', () => {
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

  it('keeps a table turn in one bubble with one Thought row for all steps', async () => {
    render(
      <AssistantParts
        parts={[
          { id: 'p0', index: 0, type: 'reasoning', summary: '**Plan**', durationMs: 4000 },
          table,
          { id: 'p2', index: 2, type: 'reasoning', summary: '**Close**', durationMs: 1000 },
          { id: 'p3', index: 3, type: 'text', text: 'Tokyo leads.' },
        ]}
      />
    )
    const bubble = screen.getByTestId('message-balloon-assistant')
    expect(await within(bubble).findByTestId('table-card')).toBeInTheDocument()
    expect(within(bubble).getByTestId('assistant-text')).toHaveTextContent('Tokyo leads.')
    const rows = screen.getAllByTestId('reasoning-row')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toHaveTextContent('Thought for 5s')
  })

  it('splits only at sources', () => {
    render(
      <AssistantParts
        parts={[
          { id: 'p0', index: 0, type: 'reasoning', summary: '', durationMs: 1000 },
          { id: 'p1', index: 1, type: 'text', text: 'Before' },
          { id: 'p2', index: 2, type: 'reasoning', summary: '', durationMs: 1000 },
          activity(3, 'Searched the web', 'done'),
          { id: 'p4', index: 4, type: 'text', text: 'After' },
          {
            id: 'p5',
            index: 5,
            type: 'sources',
            sources: [{ title: 'S', url: 'https://example.com/s' }],
          },
          { id: 'p6', index: 6, type: 'text', text: 'Last' },
        ]}
      />
    )
    const bubbles = screen.getAllByTestId('message-balloon-assistant')
    expect(bubbles).toHaveLength(2)
    expect(
      within(bubbles[0])
        .getAllByTestId('assistant-text')
        .map((t) => t.textContent)
    ).toEqual(['Before', 'After'])
    expect(within(bubbles[0]).getByTestId('activity-row')).toBeInTheDocument()
    expect(within(bubbles[1]).getByTestId('assistant-text')).toHaveTextContent('Last')
    expect(screen.getAllByTestId('reasoning-row')).toHaveLength(1)
  })
})

describe('AssistantParts width', () => {
  it('fills the message width for text and for a table or chart', () => {
    const { container, rerender } = render(
      <AssistantParts parts={[{ id: 'p0', index: 0, type: 'text', text: 'Hi' }]} />
    )
    expect(container.firstChild).toHaveClass('w-full')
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

describe('AssistantParts one balloon per reply', () => {
  const text = (index: number, value: string): Part => ({
    id: `p${index}`,
    index,
    type: 'text',
    text: value,
  })
  const sources: Part = {
    id: 'p1',
    index: 1,
    type: 'sources',
    sources: [{ title: 'Rent report', url: 'https://example.com/a' }],
    attribution: { provider: 'google', html: '<a href="https://www.google.com/">Rent</a>' },
  }
  const thinking = <span data-testid="thinking">T</span>
  const precedes = (a: Node, b: Node) =>
    (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

  it('puts the Thought row, activity and answer in one balloon', () => {
    render(
      <AssistantParts
        parts={[
          { id: 'p0', index: 0, type: 'reasoning', summary: '**Plan** x', durationMs: 2000 },
          activity(1, 'Searched the web', 'done'),
          text(2, 'Hi'),
        ]}
      />
    )
    const bubble = screen.getByTestId('message-balloon-assistant')
    expect(within(bubble).getByTestId('reasoning-row')).toHaveTextContent('Thought for 2s')
    expect(within(bubble).getByTestId('activity-row')).toHaveTextContent('Searched the web')
    expect(within(bubble).getByTestId('assistant-text')).toHaveTextContent('Hi')
  })

  it('puts thinking at the bottom of the balloon', () => {
    render(<AssistantParts parts={[text(0, 'First')]} thinking={thinking} />)
    const bubble = screen.getByTestId('message-balloon-assistant')
    expect(bubble.lastElementChild).toBe(screen.getByTestId('thinking'))
  })

  it('opens a balloon for thinking on an empty reply', () => {
    render(<AssistantParts parts={[]} thinking={thinking} />)
    expect(screen.getByTestId('message-balloon-assistant')).toContainElement(
      screen.getByTestId('thinking')
    )
  })

  it('puts thinking after sources in a new balloon, after the Search Suggestions', () => {
    render(<AssistantParts parts={[text(0, 'Rents rose.'), sources]} thinking={thinking} />)
    const bubbles = screen.getAllByTestId('message-balloon-assistant')
    expect(bubbles).toHaveLength(2)
    expect(bubbles[0]).not.toContainElement(screen.getByTestId('thinking'))
    expect(bubbles[1]).toContainElement(screen.getByTestId('thinking'))
    const suggestions = screen.getByRole('region', { name: 'Google Search Suggestions' })
    expect(precedes(bubbles[0], suggestions)).toBe(true)
    expect(precedes(suggestions, bubbles[1])).toBe(true)
  })

  it('keeps the source chips and Search Suggestions outside every balloon', () => {
    render(<AssistantParts parts={[text(0, 'Rents rose.'), sources, text(2, 'More.')]} />)
    for (const bubble of screen.getAllByTestId('message-balloon-assistant')) {
      expect(bubble).not.toContainElement(screen.getByTestId('sources'))
    }
  })
})
