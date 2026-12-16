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

function scrollTo(list: HTMLElement, scrollTop: number, scrollHeight = 2000) {
  Object.defineProperty(list, 'scrollHeight', { configurable: true, value: scrollHeight })
  Object.defineProperty(list, 'clientHeight', { configurable: true, value: 500 })
  list.scrollTop = scrollTop
  list.dispatchEvent(new Event('scroll'))
}

function scrolledUp(list: HTMLElement) {
  scrollTo(list, 1500)
  scrollTo(list, 1000)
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

  it('does not follow streamed content after the user scrolled up', () => {
    const { rerender } = render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    scrolledUp(screen.getByTestId('message-list'))
    scrollIntoView.mockClear()
    rerender(<MessageList messages={[user('hi'), assistant('A CPU is')]} streaming />)
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('scrolls to the bottom on send even after the user scrolled up', () => {
    const history = [user('hi'), assistant('hello')]
    const { rerender } = render(<MessageList messages={history} />)
    scrolledUp(screen.getByTestId('message-list'))
    scrollIntoView.mockClear()
    rerender(<MessageList messages={[...history, user('next'), assistant('')]} streaming />)
    expect(lastScroll()).toEqual({ block: 'end', behavior: 'instant' })
  })

  it('follows streamed content again once the user is back at the bottom', () => {
    const { rerender } = render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    const list = screen.getByTestId('message-list')
    scrolledUp(list)
    scrollTo(list, 1480)
    scrollIntoView.mockClear()
    rerender(<MessageList messages={[user('hi'), assistant('A CPU is')]} streaming />)
    expect(lastScroll()).toEqual({ block: 'end', behavior: 'smooth' })
  })

  it('keeps following while a smooth scroll catches up with content that grew', () => {
    const { rerender } = render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    const list = screen.getByTestId('message-list')
    scrollTo(list, 1500)
    scrollTo(list, 1600, 2600)
    scrollIntoView.mockClear()
    rerender(<MessageList messages={[user('hi'), assistant('A CPU is')]} streaming />)
    expect(lastScroll()).toEqual({ block: 'end', behavior: 'smooth' })
  })

  it('scrolls to the bottom when another conversation opens, even after the user scrolled up', () => {
    const first = [
      { ...user('a'), id: 'a1' },
      { ...assistant('A'), id: 'a2' },
    ]
    const other = [
      { ...user('b'), id: 'b1' },
      { ...assistant('B'), id: 'b2' },
    ]
    const { rerender } = render(<MessageList messages={first} conversationId="a" />)
    scrolledUp(screen.getByTestId('message-list'))
    scrollIntoView.mockClear()
    rerender(<MessageList messages={other} conversationId="b" />)
    expect(lastScroll()).toEqual({ block: 'end', behavior: 'instant' })
  })

  it('does not jump when the same conversation is refetched after the user scrolled up', () => {
    const live = [
      { ...user('a'), id: 'tmp1' },
      { ...assistant('A'), id: 'tmp2' },
    ]
    const refetched = [
      { ...user('a'), id: 'a1' },
      { ...assistant('A'), id: 'a2' },
    ]
    const { rerender } = render(<MessageList messages={live} conversationId="a" />)
    scrolledUp(screen.getByTestId('message-list'))
    scrollIntoView.mockClear()
    rerender(<MessageList messages={refetched} conversationId="a" />)
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('does not count the first send of a new chat getting its id as a switch', () => {
    const { rerender } = render(
      <MessageList messages={[user('hi'), assistant('')]} conversationId={null} streaming />
    )
    scrolledUp(screen.getByTestId('message-list'))
    scrollIntoView.mockClear()
    rerender(<MessageList messages={[user('hi'), assistant('A')]} conversationId="new" streaming />)
    expect(scrollIntoView).not.toHaveBeenCalled()
  })
})
