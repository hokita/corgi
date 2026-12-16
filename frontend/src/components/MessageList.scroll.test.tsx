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

function layout(followUpHeight: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    const id = this.dataset.testid
    if (id === 'message-list') return new DOMRect(0, 0, 390, 500)
    if (id === 'hosted-thinking') return new DOMRect(0, 400, 390, 100)
    if (id === 'message-list-end') return new DOMRect(0, 520 + followUpHeight, 390, 0)
    return new DOMRect()
  })
  Object.defineProperty(screen.getByTestId('message-list'), 'clientHeight', {
    configurable: true,
    value: 500,
  })
}

describe('MessageList scrolling', () => {
  it('scrolls instantly to the bottom when a new user message is sent', () => {
    const history = [user('hi'), assistant('hello')]
    const { rerender } = render(<MessageList messages={history} />)
    layout(50)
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

describe('MessageList follow-up thinking scroll', () => {
  const diagram = (): Message => ({
    role: 'assistant',
    content: 'Here is the flow.',
    createdAt: '',
  })
  const reasoning = (summary: string): Message => ({
    role: 'assistant',
    content: '',
    createdAt: '',
    parts: [{ id: 'r0', index: 0, type: 'reasoning', summary }],
  })

  function lastTarget() {
    return (scrollIntoView.mock.contexts.at(-1) as HTMLElement | undefined)?.dataset.testid
  }

  function send(followUp: string) {
    const history = [user('show the flow'), diagram()]
    const view = render(<MessageList messages={history} />)
    return { ...view, sent: [...history, user(followUp)] }
  }

  it('pins the section to the top when the follow-up is too tall for both', () => {
    const { rerender, sent } = send('long')
    layout(600)
    rerender(<MessageList messages={[...sent, assistant('')]} streaming />)
    expect(lastTarget()).toBe('hosted-thinking')
    expect(lastScroll()).toEqual({ block: 'start', behavior: 'instant' })
  })

  it('scrolls to the bottom as before when both fit', () => {
    const { rerender, sent } = send('short')
    layout(50)
    rerender(<MessageList messages={[...sent, assistant('')]} streaming />)
    expect(lastTarget()).toBe('message-list-end')
    expect(lastScroll()).toEqual({ block: 'end', behavior: 'instant' })
  })

  it('keeps the section pinned while the reasoning streams', () => {
    const { rerender, sent } = send('long')
    layout(600)
    rerender(<MessageList messages={[...sent, assistant('')]} streaming />)
    scrollIntoView.mockClear()
    rerender(<MessageList messages={[...sent, reasoning('**Reading** I check')]} streaming />)
    expect(lastTarget()).toBe('hosted-thinking')
  })

  it('does not re-pin the section after the user scrolled away', () => {
    const { rerender, sent } = send('long')
    layout(600)
    rerender(<MessageList messages={[...sent, assistant('')]} streaming />)
    const list = screen.getByTestId('message-list')
    list.scrollTop = 300
    list.dispatchEvent(new Event('scroll'))
    scrollIntoView.mockClear()
    rerender(<MessageList messages={[...sent, reasoning('**Reading** I check')]} streaming />)
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('follows the answer to the bottom again once it starts', () => {
    const { rerender, sent } = send('long')
    layout(600)
    rerender(<MessageList messages={[...sent, assistant('')]} streaming />)
    rerender(<MessageList messages={[...sent, assistant('The answer')]} streaming />)
    expect(lastTarget()).toBe('message-list-end')
  })
})
