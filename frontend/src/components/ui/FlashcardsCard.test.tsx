import { render, screen, fireEvent, within } from '@testing-library/react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import UiPartView from './UiPartView'
import type { UiPart } from '../../types'
import type { FlashcardsProps } from '@shared-ui/catalog'

const deck: FlashcardsProps = {
  title: "This week's mistakes",
  cards: [
    {
      front: "I'm looking forward to ___ you on Friday.",
      back: 'seeing',
      note: 'You wrote: "looking forward to see you" · Dec 11',
      tag: 'verb form',
    },
    { front: 'She is ___ honest person.', back: 'an', note: null, tag: 'article' },
    { front: "I'm good ___ cooking.", back: 'at', note: null, tag: null },
  ],
}

function part(props: unknown, overrides: Partial<UiPart> = {}): UiPart {
  return {
    id: 'p0',
    index: 0,
    type: 'ui',
    component: 'flashcards',
    version: 1,
    props,
    fallbackText: '1. Fallback list',
    ...overrides,
  }
}

const face = () => screen.getByTestId('flashcard-face')
const progress = () => screen.getByTestId('flashcards-progress')
const button = (name: string) => screen.getByRole('button', { name })

afterEach(() => {
  vi.restoreAllMocks()
})

describe('FlashcardsCard', () => {
  it('shows the first card face down in a region named by the deck', () => {
    render(<UiPartView part={part(deck)} />)
    expect(
      screen.getByRole('region', { name: "Flashcards: This week's mistakes" })
    ).toBeInTheDocument()
    expect(face().tagName).toBe('BUTTON')
    expect(face()).toHaveAttribute('aria-pressed', 'false')
    expect(face()).toHaveTextContent("I'm looking forward to ___ you on Friday.")
    expect(face()).toHaveTextContent('verb form')
    expect(face()).not.toHaveTextContent('seeing')
    expect(progress()).toHaveTextContent('Card 1 of 3')
    expect(button('Again')).toBeDisabled()
    expect(button('Got it')).toBeDisabled()
  })

  it('draws the card face as a grey panel without a second border inside the card', () => {
    render(<UiPartView part={part(deck)} />)
    expect(face()).toHaveClass('bg-gray-50')
    expect(face().className).not.toMatch(/(^|\s)border(\s|$)/)
  })

  it('flips to the answer and note, and announces the answer', () => {
    render(<UiPartView part={part(deck)} />)
    fireEvent.click(face())
    expect(face()).toHaveAttribute('aria-pressed', 'true')
    expect(face()).toHaveTextContent('seeing')
    expect(face()).toHaveTextContent('You wrote: "looking forward to see you" · Dec 11')
    expect(screen.getByTestId('flashcards-announcer')).toHaveTextContent('Answer: seeing')
    expect(button('Again')).toBeEnabled()
  })

  it('moves on with Got it, and puts a card back at the end with Again', () => {
    render(<UiPartView part={part(deck)} />)
    fireEvent.click(face())
    fireEvent.click(button('Got it'))
    expect(face()).toHaveTextContent('She is ___ honest person.')
    expect(face()).toHaveAttribute('aria-pressed', 'false')
    expect(progress()).toHaveTextContent('Card 2 of 3')
    fireEvent.click(face())
    fireEvent.click(button('Again'))
    expect(face()).toHaveTextContent("I'm good ___ cooking.")
    expect(progress()).toHaveTextContent('Card 2 of 3')
    fireEvent.click(face())
    fireEvent.click(button('Got it'))
    expect(face()).toHaveTextContent('She is ___ honest person.')
  })

  it('says when every card is known and starts again on request', () => {
    render(<UiPartView part={part(deck)} />)
    for (let i = 0; i < 3; i++) {
      fireEvent.click(face())
      fireEvent.click(button('Got it'))
    }
    expect(screen.getByText('All 3 known')).toBeInTheDocument()
    expect(screen.queryByTestId('flashcard-face')).not.toBeInTheDocument()
    fireEvent.click(button('Start again'))
    expect(progress()).toHaveTextContent('Card 1 of 3')
    expect(face()).toHaveTextContent("I'm looking forward to ___ you on Friday.")
  })

  it('shuffles the remaining cards without losing any', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    render(<UiPartView part={part(deck)} />)
    fireEvent.click(button('Shuffle'))
    const seen: string[] = []
    for (let i = 0; i < 3; i++) {
      seen.push(within(face()).getByTestId('flashcard-front').textContent ?? '')
      fireEvent.click(face())
      fireEvent.click(button('Got it'))
    }
    expect(seen[0]).not.toBe(deck.cards[0].front)
    expect([...seen].sort()).toEqual(deck.cards.map((c) => c.front).sort())
  })

  it('starts over with the new deck when the same card instance gets other props', () => {
    const other: FlashcardsProps = {
      title: 'Phrasal verbs',
      cards: [{ front: 'give ___ (stop trying)', back: 'up', note: null, tag: null }],
    }
    const { rerender } = render(<UiPartView part={part(deck)} />)
    fireEvent.click(face())
    fireEvent.click(button('Got it'))
    rerender(<UiPartView part={part(other)} />)
    expect(screen.getByRole('region', { name: 'Flashcards: Phrasal verbs' })).toBeInTheDocument()
    expect(face()).toHaveTextContent('give ___ (stop trying)')
    expect(face()).toHaveAttribute('aria-pressed', 'false')
    expect(progress()).toHaveTextContent('Card 1 of 1')
  })

  it('renders card text as plain text', () => {
    const cards = [{ ...deck.cards[1], front: '<b>bold</b> ___' }]
    const { container } = render(<UiPartView part={part({ ...deck, cards })} />)
    expect(face()).toHaveTextContent('<b>bold</b> ___')
    expect(container.querySelector('b')).toBeNull()
  })

  it.each([
    ['invalid props', part({ ...deck, cards: [] })],
    ['a newer version', part(deck, { version: 2 })],
  ])('renders the fallback text for %s', (_, uiPart) => {
    render(<UiPartView part={uiPart} />)
    expect(screen.getByTestId('ui-fallback')).toHaveTextContent('Fallback list')
    expect(screen.queryByTestId('flashcards-card')).not.toBeInTheDocument()
  })
})
