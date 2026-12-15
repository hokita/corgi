import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import AssistantParts from './AssistantParts'
import type { Part } from '../types'

vi.mock('./ui/UiPartView', () => {
  throw new TypeError('Failed to fetch dynamically imported module')
})

const swallowCaughtError = (event: ErrorEvent) => event.preventDefault()

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  window.addEventListener('error', swallowCaughtError)
})

afterEach(() => {
  window.removeEventListener('error', swallowCaughtError)
  vi.restoreAllMocks()
})

describe('AssistantParts with a stale UiPartView chunk', () => {
  it('shows the reload card inside the bubble and keeps the text around it', async () => {
    const parts: Part[] = [
      { id: 'p0', index: 0, type: 'text', text: 'Here are the rents.' },
      {
        id: 'p1',
        index: 1,
        type: 'ui',
        component: 'table',
        version: 1,
        props: {},
        fallbackText: 'Rents table',
      },
      { id: 'p2', index: 2, type: 'text', text: 'Tokyo is the most expensive.' },
    ]
    render(<AssistantParts parts={parts} />)
    const card = await screen.findByTestId('stale-chunk-card')
    expect(card).toHaveTextContent('This table needs the latest version')
    const bubble = screen.getByTestId('message-balloon-assistant')
    expect(bubble).toContainElement(card)
    expect(bubble).toHaveTextContent('Here are the rents.')
    expect(bubble).toHaveTextContent('Tokyo is the most expensive.')
  })
})
