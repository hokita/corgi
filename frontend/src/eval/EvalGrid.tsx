import MessageList from '../components/MessageList'
import { OUTPUT_MODE_LABEL } from '../outputMode'
import type { OutputMode } from '../outputMode'
import type { Message, Part } from '../types'

export interface GridEntry {
  id: string
  mode: OutputMode
  run: string
  prompt: string
  message: { content: string; parts: Part[] }
}

interface Props {
  entries: GridEntry[]
  run: string
  blind: boolean
}

const MODE_ORDER: OutputMode[] = ['tools', 'openui', 'a2ui']
const BLIND_LABELS = ['A', 'B', 'C']

function hash(text: string): number {
  let value = 2166136261
  for (let i = 0; i < text.length; i++) {
    value = Math.imul(value ^ text.charCodeAt(i), 16777619)
  }
  return value >>> 0
}

function ordered(entries: GridEntry[], blind: boolean): GridEntry[] {
  const byMode = (e: GridEntry) => MODE_ORDER.indexOf(e.mode)
  const byHash = (e: GridEntry) => hash(`${e.id}.${e.run}.${e.mode}`)
  const key = blind ? byHash : byMode
  return [...entries].sort((a, b) => key(a) - key(b))
}

function messagesOf(entry: GridEntry, blind: boolean): Message[] {
  const createdAt = '2026-12-23T00:00:00.000Z'
  return [
    { id: `${entry.id}-user`, role: 'user', content: entry.prompt, createdAt },
    {
      id: `${entry.id}-assistant`,
      role: 'assistant',
      content: entry.message.content,
      parts: entry.message.parts,
      status: 'complete',
      createdAt,
      ...(!blind && { outputMode: entry.mode }),
    },
  ]
}

export default function EvalGrid({ entries, run, blind }: Props) {
  const shown = entries.filter((e) => e.run === run)
  const ids = [...new Set(shown.map((e) => e.id))].sort()
  const rows = ids.map((id) => ({
    id,
    columns: ordered(
      shown.filter((e) => e.id === id),
      blind
    ),
  }))
  const label = (index: number, entry: GridEntry) =>
    blind ? BLIND_LABELS[index] : OUTPUT_MODE_LABEL[entry.mode]

  return (
    <main className="p-4 space-y-8 bg-gray-50">
      {rows.map(({ id, columns }) => (
        <section key={id} aria-label={id} className="space-y-2">
          <h2 className="text-sm font-semibold text-gray-700">
            {id} <span className="font-normal">{columns[0].prompt}</span>
          </h2>
          <div className="flex gap-4 items-start">
            {columns.map((entry, index) => (
              <article
                key={entry.mode}
                aria-label={label(index, entry)}
                className="w-[390px] h-[844px] shrink-0 flex flex-col bg-white border border-gray-200"
              >
                <div className="px-3 py-1 text-xs font-semibold text-gray-500 border-b border-gray-200">
                  {label(index, entry)}
                </div>
                <div className="flex-1 min-h-0 flex flex-col">
                  <MessageList messages={messagesOf(entry, blind)} />
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
      {blind && (
        <details className="text-xs text-gray-500">
          <summary>Key</summary>
          <ul>
            {rows.map(({ id, columns }) => (
              <li key={id}>
                {id}:{' '}
                {columns
                  .map(
                    (entry, index) => `${BLIND_LABELS[index]} = ${OUTPUT_MODE_LABEL[entry.mode]}`
                  )
                  .join(', ')}
              </li>
            ))}
          </ul>
        </details>
      )}
    </main>
  )
}
