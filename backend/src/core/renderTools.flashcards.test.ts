import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import { RenderSession, renderToolSpecs } from './renderTools'
import { portableSchema } from '../ui/portableSchema'
import { flashcardsFallbackText, flashcardsProps } from '../ui/shared/catalog'
import type { FlashcardsProps } from '../ui/shared/catalog'

const deck: FlashcardsProps = {
  title: 'Mistakes',
  cards: [{ front: 'She is ___ honest person.', back: 'an', note: null, tag: null }],
}

function call(args: unknown, callId = 'c1') {
  return { callId, name: 'render_flashcards', args }
}

describe('render_flashcards', () => {
  it('is declared with the portable flashcards schema only when flashcards are enabled', () => {
    expect(renderToolSpecs(['sequence']).map((s) => s.name)).not.toContain('render_flashcards')
    const spec = renderToolSpecs(['flashcards'])[0]
    expect(spec.name).toBe('render_flashcards')
    expect(spec.inputSchema).toEqual(portableSchema(z.toJSONSchema(flashcardsProps)))
    expect(spec.description).toContain('get_english_mistakes')
  })

  it('turns a valid deck into a flashcards ui item when there is study material', () => {
    const session = new RenderSession(['flashcards'])
    expect(session.handle(call(deck), { hasData: false, studyMaterial: true })).toEqual({
      result: { ok: true },
      item: {
        type: 'ui',
        component: 'flashcards',
        version: 1,
        props: deck,
        fallbackText: flashcardsFallbackText(deck),
      },
    })
  })

  it('refuses without study material, even when other data exists', () => {
    const session = new RenderSession(['flashcards'])
    expect(session.handle(call(deck), { hasData: true, studyMaterial: false }).result).toEqual({
      ok: false,
      errors: [
        'No material for flashcards: call get_english_mistakes first, or ask the user to paste what to study.',
      ],
      next: 'Do not make flashcards from memory. Call get_english_mistakes first, or ask the user to paste what to study.',
    })
  })

  it('asks for one fix, then withdraws the tool', () => {
    const session = new RenderSession(['flashcards'])
    const context = { hasData: false, studyMaterial: true }
    expect(session.handle(call({ ...deck, cards: [] }), context).result).toMatchObject({
      ok: false,
      next: 'Fix these errors and call render_flashcards once more.',
    })
    expect(session.handle(call({ ...deck, cards: [] }, 'c2'), context).result).toMatchObject({
      next: 'Do not call render_flashcards again. List the cards as a numbered list in your reply instead.',
    })
  })
})
