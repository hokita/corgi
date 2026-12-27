import { describe, expect, it } from 'vitest'
import {
  corgiFailureNotice,
  corgiOutline,
  diagramFallbackText,
  flashcardsFallbackText,
  sequenceFallbackText,
  validateDiagram,
  validateFlashcards,
  validateSequence,
} from './shared/catalog'

const twoStarts = {
  kind: 'state',
  title: 'Order states',
  direction: null,
  nodes: [
    { id: 'client_a', label: 'Client A', shape: 'start' },
    { id: 'client_b', label: 'Client B', shape: 'start' },
    { id: 'paid', label: 'Paid', shape: 'state' },
  ],
  edges: [
    { from: 'client_a', to: 'paid', label: 'pay' },
    { from: 'client_b', to: 'paid', label: null },
  ],
  caption: null,
}

describe('corgiFailureNotice', () => {
  it.each([
    ['Diagram', "This diagram couldn't be shown."],
    ['Sequence', "This sequence diagram couldn't be shown."],
    ['Flashcards', "These flashcards couldn't be shown."],
  ] as const)('names a %s plainly', (name, notice) => {
    expect(corgiFailureNotice(name)).toBe(notice)
  })
})

describe('corgiOutline', () => {
  it('outlines a diagram that breaks a rule, from its title, nodes and edges', () => {
    expect(validateDiagram(twoStarts).ok).toBe(false)
    expect(corgiOutline('Diagram', twoStarts)).toBe(
      [
        '**Order states**',
        '',
        '1. Client A',
        '   - pay → Paid',
        '2. Client B',
        '   - → Paid',
        '3. Paid',
      ].join('\n')
    )
  })

  it('outlines a valid diagram exactly as its fallback text does', () => {
    const valid = {
      ...twoStarts,
      kind: 'flowchart',
      nodes: twoStarts.nodes.map((n) => ({ ...n, shape: null, tone: 'neutral' })),
    }
    const checked = validateDiagram(valid)
    if (!checked.ok) throw new Error(checked.errors.join('; '))
    expect(corgiOutline('Diagram', valid)).toBe(diagramFallbackText(checked.props))
  })

  it('outlines a sequence whose message names an unknown participant', () => {
    const sequence = {
      title: 'Login',
      participants: [
        { id: 'app', label: 'App' },
        { id: 'api', label: 'API' },
      ],
      messages: [
        { from: 'app', to: 'api', label: 'POST /login', style: null },
        { from: 'api', to: 'ghost', label: 'token', style: 'reply' },
      ],
      caption: null,
    }
    expect(validateSequence(sequence).ok).toBe(false)
    expect(corgiOutline('Sequence', sequence)).toBe(
      ['**Login**', '', '1. App → API: POST /login', '2. API → ghost (reply): token'].join('\n')
    )
  })

  it('outlines a valid sequence exactly as its fallback text does', () => {
    const sequence = {
      title: 'Login',
      participants: [
        { id: 'app', label: 'App' },
        { id: 'api', label: 'API' },
      ],
      messages: [{ from: 'app', to: 'api', label: 'POST /login', style: null }],
      caption: null,
    }
    const checked = validateSequence(sequence)
    if (!checked.ok) throw new Error(checked.errors.join('; '))
    expect(corgiOutline('Sequence', sequence)).toBe(sequenceFallbackText(checked.props))
  })

  it('outlines flashcards with an over-long front', () => {
    const deck = {
      title: 'Verbs',
      cards: [
        { front: 'x'.repeat(250), back: 'long', note: null },
        { front: 'taberu', back: 'to eat', note: 'ichidan' },
      ],
    }
    expect(validateFlashcards(deck).ok).toBe(false)
    expect(corgiOutline('Flashcards', deck)).toBe(
      [
        '**Verbs**',
        '',
        `1. ${'x'.repeat(250)} → **long**`,
        '2. taberu → **to eat** (ichidan)',
      ].join('\n')
    )
  })

  it('outlines valid flashcards exactly as their fallback text does', () => {
    const deck = {
      title: 'Verbs',
      cards: [{ front: 'taberu', back: 'to eat', note: null, tag: 'verb' }],
    }
    const checked = validateFlashcards(deck)
    if (!checked.ok) throw new Error(checked.errors.join('; '))
    expect(corgiOutline('Flashcards', deck)).toBe(flashcardsFallbackText(checked.props))
  })

  it('skips entries it cannot read and keeps the rest', () => {
    expect(
      corgiOutline('Diagram', {
        title: 42,
        nodes: [{ id: 'a', label: 'Start' }, 'junk', { id: 'b' }, { id: 'c', label: 'End' }],
        edges: [{ from: 'a', to: 'c', label: null }, { from: 'a' }],
      })
    ).toBe(['1. Start', '   - → End', '2. End'].join('\n'))
  })

  it('is empty when nothing is readable', () => {
    expect(corgiOutline('Diagram', { nodes: 'none' })).toBe('')
    expect(corgiOutline('Sequence', null)).toBe('')
    expect(corgiOutline('Flashcards', { title: '', cards: [] })).toBe('')
  })

  it('keeps markdown in labels inert', () => {
    const outline = corgiOutline('Flashcards', {
      title: '[click](https://evil.example)',
      cards: [{ front: '**a**', back: 'b' }],
    })
    expect(outline).toContain('\\[click\\](https://evil.example)')
    expect(outline).toContain('\\*\\*a\\*\\*')
  })
})

describe('corgiOutline escapes model text everywhere (Codex 5055880700)', () => {
  it('escapes an unknown Sequence participant instead of inserting it raw', () => {
    const outline = corgiOutline('Sequence', {
      participants: [{ id: 'a', label: 'App' }],
      messages: [{ from: '![remote](https://example.com/pixel.png)', to: 'a', label: 'hi' }],
    })
    expect(outline).toContain('1. \\!\\[remote\\](https://example.com/pixel.png) → App: hi')
  })

  it('escapes HTML entities so they show as typed', () => {
    const outline = corgiOutline('Flashcards', { cards: [{ front: '&lt;b&gt; &amp;', back: 'b' }] })
    expect(outline).toBe('1. \\&lt;b\\&gt; \\&amp; → **b**')
  })
})
