import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import A2uiPartView from './A2uiPartView'

vi.mock('./a2ui/A2uiSurfaceView', () => {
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

describe('A2uiPartView when the renderer chunk fails to load', () => {
  it('chunk load failure shows fallbackText', async () => {
    render(
      <A2uiPartView
        part={{
          id: 'p1',
          index: 0,
          type: 'ui',
          component: 'a2ui',
          version: 1,
          props: { messages: [{ version: '1.0', createSurface: { surfaceId: 'answer' } }] },
          fallbackText: 'See [Shop](https://shop.example.com/a)',
        }}
        messageId="m1"
        enabled
      />
    )
    const fallback = await screen.findByTestId('ui-fallback')
    expect(fallback).toHaveTextContent('See Shop')
    expect(fallback.querySelector('a')).toHaveAttribute('referrerpolicy', 'no-referrer')
  })
})
