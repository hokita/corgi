import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import OpenUiPartView from './OpenUiPartView'

vi.mock('./openui/OpenUiProgram', () => {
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

describe('OpenUiPartView when the renderer chunk fails to load', () => {
  it('chunk load failure shows fallbackText', async () => {
    render(
      <OpenUiPartView
        part={{
          id: 'p1',
          index: 0,
          type: 'ui',
          component: 'openui',
          version: 1,
          props: { source: 'root = Card([TextContent("hi")])' },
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
