import { render, screen, act, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import MessageList from './MessageList'
import type { Message } from '../types'

const user = (content: string): Message => ({ role: 'user', content, createdAt: '' })
const assistant = (content: string): Message => ({ role: 'assistant', content, createdAt: '' })

const CLIENT_HEIGHT = 500
let viewport: EventTarget

beforeEach(() => {
  viewport = new EventTarget()
  vi.stubGlobal('visualViewport', viewport)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function list() {
  return screen.getByTestId('message-list')
}

function setHeight(scrollHeight: number) {
  Object.defineProperty(list(), 'scrollHeight', { configurable: true, value: scrollHeight })
  Object.defineProperty(list(), 'clientHeight', { configurable: true, value: CLIENT_HEIGHT })
}

function scrollEvent(scrollTop: number, scrollHeight = 2000) {
  setHeight(scrollHeight)
  list().scrollTop = scrollTop
  fireEvent.scroll(list())
}

function atBottom(scrollHeight = 2000) {
  scrollEvent(scrollHeight - CLIENT_HEIGHT, scrollHeight)
}

function parkAt(scrollTop: number) {
  list().scrollTop = scrollTop
}

function wheelUp() {
  atBottom()
  fireEvent.wheel(list(), { deltaY: -120 })
  scrollEvent(1000)
}

function touchDragUp() {
  atBottom()
  fireEvent.touchStart(list(), { touches: [{ clientY: 100 }] })
  fireEvent.touchMove(list(), { touches: [{ clientY: 300 }] })
  scrollEvent(1000)
}

function keyUp() {
  atBottom()
  fireEvent.keyDown(list(), { key: 'PageUp' })
  scrollEvent(1000)
}

function scrollbarDragUp() {
  atBottom()
  fireEvent.pointerDown(list())
  scrollEvent(1300)
  scrollEvent(1000)
  fireEvent.pointerUp(list())
}

describe('MessageList scrolling', () => {
  it('scrolls the list to its true bottom when a new user message is sent', () => {
    const history = [user('hi'), assistant('hello')]
    const { rerender } = render(<MessageList messages={history} />)
    setHeight(2000)
    parkAt(0)
    rerender(<MessageList messages={[...history, user('next'), assistant('')]} streaming />)
    expect(list().scrollTop).toBe(2000)
  })

  it('follows streamed content to the true bottom', () => {
    const { rerender } = render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    atBottom()
    setHeight(2300)
    rerender(<MessageList messages={[user('hi'), assistant('A CPU is')]} streaming />)
    expect(list().scrollTop).toBe(2300)
  })

  it('keeps following when a follow scroll moves up a little while a large chunk lands, with no user input', () => {
    const { rerender } = render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    atBottom()
    scrollEvent(1491, 2000)
    scrollEvent(1490, 2045)
    setHeight(2400)
    rerender(<MessageList messages={[user('hi'), assistant('A long chunk')]} streaming />)
    expect(list().scrollTop).toBe(2400)
  })

  it('keeps following when content shrinks and clamps the scroll position', () => {
    const { rerender } = render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    atBottom()
    scrollEvent(900, 1400)
    setHeight(2100)
    rerender(<MessageList messages={[user('hi'), assistant('More')]} streaming />)
    expect(list().scrollTop).toBe(2100)
  })

  it.each([
    ['a wheel up', wheelUp],
    ['a touch drag up', touchDragUp],
    ['a scroll key', keyUp],
    ['a scrollbar drag up', scrollbarDragUp],
  ])('stops following streamed content after %s', (_, scrollUp) => {
    const { rerender } = render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    scrollUp()
    setHeight(2300)
    rerender(<MessageList messages={[user('hi'), assistant('A CPU is')]} streaming />)
    expect(list().scrollTop).toBe(1000)
  })

  it('does not stop following on a wheel up when the list cannot scroll', () => {
    const { rerender } = render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    setHeight(CLIENT_HEIGHT)
    fireEvent.wheel(list(), { deltaY: -120 })
    setHeight(900)
    rerender(<MessageList messages={[user('hi'), assistant('A CPU is')]} streaming />)
    expect(list().scrollTop).toBe(900)
  })

  it('follows again once the user scrolls back down into the bottom 40 px', () => {
    const { rerender } = render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    wheelUp()
    scrollEvent(1470)
    setHeight(2300)
    rerender(<MessageList messages={[user('hi'), assistant('A CPU is')]} streaming />)
    expect(list().scrollTop).toBe(2300)
  })

  it('does not resume while the user is still scrolling up inside the bottom 40 px', () => {
    const { rerender } = render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    atBottom()
    fireEvent.wheel(list(), { deltaY: -10 })
    scrollEvent(1490)
    setHeight(2300)
    rerender(<MessageList messages={[user('hi'), assistant('A CPU is')]} streaming />)
    expect(list().scrollTop).toBe(1490)
  })

  it('re-pins to the bottom when the visual viewport resizes while following', () => {
    render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    atBottom()
    setHeight(2200)
    act(() => {
      viewport.dispatchEvent(new Event('resize'))
    })
    expect(list().scrollTop).toBe(2200)
  })

  it('does not re-pin on a viewport resize after the user scrolled up', () => {
    render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    wheelUp()
    act(() => {
      viewport.dispatchEvent(new Event('resize'))
    })
    expect(list().scrollTop).toBe(1000)
  })

  it('scrolls to the bottom on send even after the user scrolled up', () => {
    const history = [user('hi'), assistant('hello')]
    const { rerender } = render(<MessageList messages={history} />)
    wheelUp()
    setHeight(2200)
    rerender(<MessageList messages={[...history, user('next'), assistant('')]} streaming />)
    expect(list().scrollTop).toBe(2200)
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
    wheelUp()
    setHeight(2600)
    rerender(<MessageList messages={other} conversationId="b" />)
    expect(list().scrollTop).toBe(2600)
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
    wheelUp()
    rerender(<MessageList messages={refetched} conversationId="a" />)
    expect(list().scrollTop).toBe(1000)
  })

  it('does not count the first send of a new chat getting its id as a switch', () => {
    const { rerender } = render(
      <MessageList messages={[user('hi'), assistant('')]} conversationId={null} streaming />
    )
    wheelUp()
    rerender(<MessageList messages={[user('hi'), assistant('A')]} conversationId="new" streaming />)
    expect(list().scrollTop).toBe(1000)
  })

  it('stops following after a scroll key pressed with the page focused', () => {
    const { rerender } = render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    atBottom()
    fireEvent.keyDown(document.body, { key: 'PageUp' })
    scrollEvent(1000)
    setHeight(2300)
    rerender(<MessageList messages={[user('hi'), assistant('A CPU is')]} streaming />)
    expect(list().scrollTop).toBe(1000)
  })

  it('keeps following when ArrowUp moves the caret in a text field', () => {
    const { rerender } = render(
      <>
        <MessageList messages={[user('hi'), assistant('')]} streaming />
        <textarea aria-label="draft" />
      </>
    )
    atBottom()
    fireEvent.keyDown(screen.getByLabelText('draft'), { key: 'ArrowUp' })
    setHeight(2300)
    rerender(
      <>
        <MessageList messages={[user('hi'), assistant('A CPU is')]} streaming />
        <textarea aria-label="draft" />
      </>
    )
    expect(list().scrollTop).toBe(2300)
  })

  it('keeps following after a scrollbar drag that was released outside the list', () => {
    const { rerender } = render(<MessageList messages={[user('hi'), assistant('')]} streaming />)
    atBottom()
    fireEvent.pointerDown(list())
    fireEvent.pointerUp(document.body)
    scrollEvent(900, 1400)
    scrollEvent(880, 1380)
    setHeight(2300)
    rerender(<MessageList messages={[user('hi'), assistant('A CPU is')]} streaming />)
    expect(list().scrollTop).toBe(2300)
  })

  it('keeps following after a scroll key pressed inside another scroll container', () => {
    const page = (text: string) => (
      <>
        <MessageList messages={[user('hi'), assistant(text)]} streaming />
        <nav style={{ overflowY: 'auto' }}>
          <button type="button">Delete conversation</button>
        </nav>
      </>
    )
    const { rerender } = render(page(''))
    atBottom()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Delete conversation' }), {
      key: 'PageUp',
    })
    setHeight(2300)
    rerender(page('A CPU is'))
    expect(list().scrollTop).toBe(2300)
  })

  it('keeps following after a scroll key pressed inside a dialog', () => {
    const page = (text: string) => (
      <>
        <MessageList messages={[user('hi'), assistant(text)]} streaming />
        <div role="dialog">
          <button type="button">Close</button>
        </div>
      </>
    )
    const { rerender } = render(page(''))
    atBottom()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'ArrowUp' })
    setHeight(2300)
    rerender(page('A CPU is'))
    expect(list().scrollTop).toBe(2300)
  })

  it('stops following after a scroll key pressed on an element inside the list', () => {
    const { rerender } = render(
      <MessageList messages={[user('hi'), assistant('hello')]} streaming />
    )
    atBottom()
    fireEvent.keyDown(screen.getByTitle('Copy answer'), { key: 'PageUp' })
    scrollEvent(1000)
    setHeight(2300)
    rerender(<MessageList messages={[user('hi'), assistant('hello there')]} streaming />)
    expect(list().scrollTop).toBe(1000)
  })
})
