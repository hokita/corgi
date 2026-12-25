import type { ComponentRenderProps } from '@openuidev/react-lang'
import type { ReactNode } from 'react'
import schema from '../../../ui/openui-library.schema.json'
import { fillNulls } from '../../../ui/jsonSchema'
import type { JsonSchema } from '../../../ui/jsonSchema'
import { validateDiagram, validateFlashcards, validateSequence } from '../../../ui/catalog'
import type { CorgiBlockName, Validation } from '../../../ui/catalog'
import MarkdownMessage from '../../MarkdownMessage'
import DiagramCard from '../../ui/DiagramCard'
import SequenceCard from '../../ui/SequenceCard'
import FlashcardsCard from '../../ui/FlashcardsCard'
import CorgiFailure from '../CorgiFailure'

type ViewProps = ComponentRenderProps<Record<string, unknown>>

const defs = schema.$defs as Record<string, JsonSchema>

function Markdown({ text }: { text: unknown }) {
  return <MarkdownMessage content={typeof text === 'string' ? text : ''} externalLinks />
}

const TEXT_SIZE: Record<string, string> = {
  small: 'text-xs',
  'small-heavy': 'text-xs font-semibold',
  large: 'text-base',
  'large-heavy': 'text-base font-semibold',
}

const CALLOUT_TONE: Record<string, string> = {
  info: 'border-blue-200 bg-blue-50',
  warning: 'border-amber-200 bg-amber-50',
  error: 'border-red-200 bg-red-50',
  success: 'border-green-200 bg-green-50',
  neutral: 'border-gray-200 bg-gray-50',
}

export function TextContentView({ props }: ViewProps) {
  return (
    <div className={`text-sm text-gray-900 ${TEXT_SIZE[String(props.size)] ?? ''}`}>
      <Markdown text={props.text} />
    </div>
  )
}

export function MarkDownRendererView({ props }: ViewProps) {
  return (
    <div className="text-sm text-gray-900">
      <Markdown text={props.textMarkdown} />
    </div>
  )
}

export function CalloutView({ props }: ViewProps) {
  return (
    <div
      role="note"
      className={`rounded-lg border px-3 py-2 text-sm text-gray-900 ${CALLOUT_TONE[String(props.variant)] ?? CALLOUT_TONE.info}`}
    >
      <p className="font-semibold">{String(props.title ?? '')}</p>
      <Markdown text={props.description} />
    </div>
  )
}

function withoutNumber(title: string, n: number): string {
  const match = new RegExp(`^${n}[.)]\\s+`).exec(title)
  return match ? title.slice(match[0].length) : title
}

export function StepsView({ props }: ViewProps) {
  const items = Array.isArray(props.items) ? props.items : []
  return (
    <ol className="flex flex-col gap-2 text-sm text-gray-900">
      {items.map((item, i) => {
        const step = (item as { props?: Record<string, unknown> }).props ?? {}
        return (
          <li key={i} className="flex gap-2">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gray-900 text-xs text-white">
              {i + 1}
            </span>
            <div className="min-w-0">
              <p className="font-semibold">{withoutNumber(String(step.title ?? ''), i + 1)}</p>
              <Markdown text={step.details} />
            </div>
          </li>
        )
      })}
    </ol>
  )
}

interface CorgiCardProps<P> {
  name: CorgiBlockName
  value: unknown
  validate: (value: unknown) => Validation<P>
  Card: (args: { props: P }) => ReactNode
}

function CorgiCard<P>({ name, value, validate, Card }: CorgiCardProps<P>) {
  const filled = fillNulls(defs[name], value)
  const checked = validate(filled)
  if (checked.ok) return <Card props={checked.props} />
  return <CorgiFailure name={name} value={filled} />
}

export function DiagramView({ props }: ViewProps) {
  return <CorgiCard name="Diagram" value={props} validate={validateDiagram} Card={DiagramCard} />
}

export function SequenceView({ props }: ViewProps) {
  return <CorgiCard name="Sequence" value={props} validate={validateSequence} Card={SequenceCard} />
}

export function FlashcardsView({ props }: ViewProps) {
  return (
    <CorgiCard
      name="Flashcards"
      value={props}
      validate={validateFlashcards}
      Card={FlashcardsCard}
    />
  )
}
