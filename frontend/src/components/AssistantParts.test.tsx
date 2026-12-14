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
