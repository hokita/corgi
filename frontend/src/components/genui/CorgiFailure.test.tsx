import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import CorgiFailure from './CorgiFailure'

const HOSTILE = [
  '![remote](https://example.com/pixel.png)',
  '[go](https://example.com/a)',
  '<img src="https://example.com/x.png" onerror="alert(1)">',
  '`code` and **bold**',
  '&lt;b&gt; stays &amp; as typed',
  'see https://bare.example.com/a and www.example.com',
]

function literal(failure: HTMLElement) {
  expect(failure.querySelector('img')).toBeNull()
  expect(failure.querySelector('a')).toBeNull()
  expect(failure.querySelectorAll('code')).toHaveLength(0)
  for (const text of HOSTILE) expect(failure).toHaveTextContent(text)
}

describe('CorgiFailure shows model text literally (Codex 5055880700)', () => {
  it('in Diagram node labels, edge labels and the title', () => {
    render(
      <CorgiFailure
        name="Diagram"
        value={{
          title: HOSTILE[3],
          nodes: HOSTILE.map((label, i) => ({ id: `n${i}`, label })),
          edges: [{ from: 'n0', to: 'missing ![t](https://example.com/t.png)', label: HOSTILE[1] }],
        }}
      />
    )
    literal(screen.getByTestId('corgi-failure'))
  })

  it('in Sequence participant names, unknown participants and message labels', () => {
    render(
      <CorgiFailure
        name="Sequence"
        value={{
          title: 'Calls',
          participants: [{ id: 'a', label: HOSTILE[2] }],
          messages: [
            { from: HOSTILE[0], to: 'a', label: HOSTILE[1] },
            { from: 'a', to: HOSTILE[4], label: HOSTILE[3] },
            { from: 'a', to: 'a', label: HOSTILE[5] },
          ],
        }}
      />
    )
    literal(screen.getByTestId('corgi-failure'))
  })

  it('in Flashcards fronts, backs and notes', () => {
    render(
      <CorgiFailure
        name="Flashcards"
        value={{
          title: 'Deck',
          cards: [
            { front: HOSTILE[0], back: HOSTILE[1], note: HOSTILE[2] },
            { front: HOSTILE[3], back: HOSTILE[4] },
            { front: HOSTILE[5], back: 'b' },
          ],
        }}
      />
    )
    literal(screen.getByTestId('corgi-failure'))
  })
})
