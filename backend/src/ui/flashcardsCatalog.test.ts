import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import {
  MAX_FLASHCARDS,
  flashcardsFallbackText,
  flashcardsProps,
  validateFlashcards,
} from './shared/catalog'
import type { FlashcardsProps } from './shared/catalog'
import { portableSchema } from './portableSchema'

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
  ],
}

function errorsOf(value: unknown): string[] {
  const result = validateFlashcards(value)
  return result.ok ? [] : result.errors
}

describe('validateFlashcards', () => {
  it('accepts a deck and drops unknown keys', () => {
    expect(validateFlashcards({ ...deck, extra: 1 })).toEqual({ ok: true, props: deck })
  })

  it('needs 1 to 30 cards with a front and a back', () => {
    expect(errorsOf({ ...deck, cards: [] })).toEqual([
      'cards: Too small: expected array to have >=1 items',
    ])
    const many = Array.from({ length: MAX_FLASHCARDS + 1 }, () => deck.cards[1])
    expect(errorsOf({ ...deck, cards: many })).toEqual([
      `cards: Too big: expected array to have <=${MAX_FLASHCARDS} items`,
    ])
    expect(errorsOf({ ...deck, cards: [{ ...deck.cards[1], back: '' }] })).toEqual([
      'cards.0.back: Too small: expected string to have >=1 characters',
    ])
  })
})

describe('flashcards schema', () => {
  it('fits the portable subset', () => {
    expect(() => portableSchema(z.toJSONSchema(flashcardsProps))).not.toThrow()
  })
})

describe('flashcardsFallbackText', () => {
  it('lists each card as front, bold answer and note, escaped as plain text', () => {
    expect(flashcardsFallbackText(deck)).toBe(
      [
        "**This week's mistakes**",
        '',
        '1. I\'m looking forward to \\_\\_\\_ you on Friday. → **seeing** (You wrote: "looking forward to see you" · Dec 11)',
        '2. She is \\_\\_\\_ honest person. → **an**',
      ].join('\n')
    )
  })
})
