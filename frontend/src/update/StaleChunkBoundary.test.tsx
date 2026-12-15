import { Suspense, lazy } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import StaleChunkBoundary from './StaleChunkBoundary'
import { uiNoun } from './uiNoun'
import { AppUpdateContext } from './AppUpdateContext'

const Broken = lazy(() =>
  Promise.reject(new TypeError('Failed to fetch dynamically imported module'))
)

const swallowCaughtError = (event: ErrorEvent) => event.preventDefault()

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  window.addEventListener('error', swallowCaughtError)
})

afterEach(() => {
  window.removeEventListener('error', swallowCaughtError)
  vi.restoreAllMocks()
})

function renderBroken(reload = vi.fn()) {
  render(
    <AppUpdateContext.Provider value={reload}>
      <p>Earlier text</p>
      <StaleChunkBoundary noun="table">
        <Suspense fallback={null}>
          <Broken />
        </Suspense>
      </StaleChunkBoundary>
    </AppUpdateContext.Provider>
  )
  return reload
}

describe('StaleChunkBoundary', () => {
  it('renders the reload card when the lazy child fails, and keeps its siblings', async () => {
    renderBroken()
    const card = await screen.findByTestId('stale-chunk-card')
    expect(card).toHaveTextContent('This table needs the latest version')
    expect(screen.getByText('Earlier text')).toBeInTheDocument()
  })

  it('Reload to show it calls the app reload', async () => {
    const reload = renderBroken()
    fireEvent.click(await screen.findByRole('button', { name: 'Reload to show it' }))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('renders its children when nothing fails', () => {
    render(
      <StaleChunkBoundary noun="chart">
        <p>chart here</p>
      </StaleChunkBoundary>
    )
    expect(screen.getByText('chart here')).toBeInTheDocument()
  })
})

describe('uiNoun', () => {
  it.each([
    ['table', 'table'],
    ['bar_chart', 'chart'],
    ['line_chart', 'chart'],
    ['flowchart', 'diagram'],
    ['state_diagram', 'diagram'],
    ['something_new', 'content'],
  ])('names %s as %s', (component, noun) => {
    expect(uiNoun(component)).toBe(noun)
  })
})
