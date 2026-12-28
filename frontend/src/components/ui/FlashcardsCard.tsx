import { useState } from 'react'
import type { FlashcardsProps } from '@shared-ui/catalog'

interface Session {
  deck: string
  queue: number[]
  known: number
  flipped: boolean
}

function fresh(deck: FlashcardsProps): Session {
  return {
    deck: JSON.stringify(deck),
    queue: deck.cards.map((_, i) => i),
    known: 0,
    flipped: false,
  }
}

function shuffled(queue: number[]): number[] {
  const order = [...queue]
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const swap = order[i]
    order[i] = order[j]
    order[j] = swap
  }
  return order
}

const ACTION =
  'flex-1 rounded-control px-3 py-2 text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed'

export default function FlashcardsCard({ props }: { props: FlashcardsProps }) {
  const [session, setSession] = useState<Session>(() => fresh(props))
  const current = session.deck === JSON.stringify(props) ? session : fresh(props)
  if (current !== session) setSession(current)

  const total = props.cards.length
  const done = current.queue.length === 0
  const card = done ? null : props.cards[current.queue[0]]

  const update = (next: Partial<Session>) => setSession({ ...current, ...next })
  const flip = () => update({ flipped: !current.flipped })
  const gotIt = () =>
    update({ queue: current.queue.slice(1), known: current.known + 1, flipped: false })
  const again = () =>
    update({ queue: [...current.queue.slice(1), current.queue[0]], flipped: false })
  const shuffle = () => update({ queue: shuffled(current.queue), flipped: false })

  return (
    <section
      data-testid="flashcards-card"
      aria-label={`Flashcards: ${props.title}`}
      className="w-full max-w-full rounded-container border border-gray-200 bg-white p-3"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-900">{props.title}</h3>
        <p data-testid="flashcards-progress" className="shrink-0 text-xs text-gray-500">
          {done ? `${total} of ${total} known` : `Card ${current.known + 1} of ${total}`}
        </p>
      </div>
      {card ? (
        <>
          <button
            type="button"
            data-testid="flashcard-face"
            aria-pressed={current.flipped}
            onClick={flip}
            className="mt-2 w-full rounded-container border border-gray-200 bg-gray-50 px-3 py-4 text-center"
          >
            {card.tag && <span className="block text-xs text-gray-500">{card.tag}</span>}
            <span data-testid="flashcard-front" className="mt-1 block text-base text-gray-900">
              {card.front}
            </span>
            {current.flipped ? (
              <span className="mt-3 block border-t border-dashed border-gray-300 pt-3">
                <span className="block text-lg font-semibold text-emerald-700">{card.back}</span>
                {card.note && <span className="mt-1 block text-xs text-gray-600">{card.note}</span>}
              </span>
            ) : (
              <span className="mt-3 block text-xs text-accent">Tap to show the answer</span>
            )}
          </button>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={!current.flipped}
              onClick={again}
              className={`${ACTION} border border-red-300 text-red-700`}
            >
              Again
            </button>
            <button
              type="button"
              disabled={!current.flipped}
              onClick={gotIt}
              className={`${ACTION} bg-emerald-700 text-white`}
            >
              Got it
            </button>
          </div>
          <button
            type="button"
            onClick={shuffle}
            className="mt-2 text-xs font-medium text-accent hover:underline"
          >
            Shuffle
          </button>
        </>
      ) : (
        <div className="mt-2 rounded-container bg-emerald-50 px-3 py-4 text-center">
          <p className="text-sm font-semibold text-emerald-800">{`All ${total} known`}</p>
          <button
            type="button"
            onClick={() => setSession(fresh(props))}
            className="mt-2 text-sm font-medium text-accent hover:underline"
          >
            Start again
          </button>
        </div>
      )}
      <div data-testid="flashcards-announcer" aria-live="polite" className="sr-only">
        {card && current.flipped ? `Answer: ${card.back}` : ''}
      </div>
    </section>
  )
}
