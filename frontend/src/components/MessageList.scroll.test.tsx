import { render, screen, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import MessageList from './MessageList'
import type { Message } from '../types'

const user = (content: string): Message => ({ role: 'user', content, createdAt: '' })
const assistant = (content: string): Message => ({ role: 'assistant', content, createdAt: '' })

let scrollIntoView: ReturnType<typeof vi.spyOn>
let viewport: EventTarget

beforeEach(() => {
  scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView')
  viewport = new EventTarget()
  vi.stubGlobal('visualViewport', viewport)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function lastScroll() {
  return scrollIntoView.mock.calls.at(-1)?.[0]
}

function scrolledUp(list: HTMLElement) {
  Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 2000 })
  Object.defineProperty(list, 'clientHeight', { configurable: true, value: 500 })
  list.scrollTop = 1000
  list.dispatchEvent(new Event('scroll'))
}

describe('MessageList scrolling', () => {
  it('scrolls instantly to the bottom when a new user message is sent', () => {
    const history = [user('hi'), assistant('hello')]
    const { rerender } = render(<MessageList messages={history} />)
    rerender(<MessageList messages={[...history, user('next'), assistant('')]} streaming />)
    expect(lastScroll()).toEqual({ block: 'end', behavior: 'instant' })
  })

  it('scrolls smoothly for streamed content', () => {
    const sent = [user('hi'), assistant('')]
    const { rerender } = render(<MessageList messages={sent} streaming />)
    rerender(<MessageList messages={[user('hi'), assistant('A CPU is')]} streaming />)
    expect(lastScroll()).toEqual({ block: 'end', behavior: 'smooth' })
  })

  it('re-pins to the bottom when the visual viewport resizes while at the bottom', () => {
    render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    scrollIntoView.mockClear()
    act(() => {
      viewport.dispatchEvent(new Event('resize'))
    })
    expect(lastScroll()).toEqual({ block: 'end', behavior: 'instant' })
  })

  it('does not re-pin after the user scrolled up', () => {
    render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    scrolledUp(screen.getByTestId('message-list'))
    scrollIntoView.mockClear()
    act(() => {
      viewport.dispatchEvent(new Event('resize'))
    })
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('re-pins again once the user is back at the bottom', () => {
    render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    const list = screen.getByTestId('message-list')
    scrolledUp(list)
    list.scrollTop = 1480
    list.dispatchEvent(new Event('scroll'))
    scrollIntoView.mockClear()
    act(() => {
      viewport.dispatchEvent(new Event('resize'))
    })
    expect(scrollIntoView).toHaveBeenCalledOnce()
  })
})
