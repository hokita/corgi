import { createElement } from 'react'
import { z } from 'zod'
import { createLibrary, defineComponent } from '@openuidev/react-lang'
import type { ComponentRenderer, DefinedComponent, Library } from '@openuidev/react-lang'
import { openuiChatLibrary } from '@openuidev/react-ui/genui-lib'
import schema from '@shared-ui/openui-library.schema.json'
import type { JsonSchema } from '@shared-ui/jsonSchema'
import {
  CalloutView,
  DiagramView,
  FlashcardsView,
  MarkDownRendererView,
  SequenceView,
  StepsView,
  TextContentView,
} from './views'
import { TableView } from './TableView'

const OPENUI_ROOT = 'Card'

const CORGI_SLOTS = ['Card.children', 'TabItem.content', 'AccordionItem.content']

const defs = schema.$defs as Record<string, JsonSchema>

type View = ComponentRenderer<Record<string, unknown>>

const CORGI_TEXT_VIEWS: Record<string, View> = {
  TextContent: TextContentView,
  MarkDownRenderer: MarkDownRendererView,
  Callout: CalloutView,
  Steps: StepsView,
}

const CORGI_CARDS: Record<string, View> = {
  Diagram: DiagramView,
  Sequence: SequenceView,
  Flashcards: FlashcardsView,
}

const SHOWN_AS_SUGGESTION_CHIPS = ['FollowUpBlock', 'FollowUpItem']

const nothing: View = () => null

function argumentsOf(def: JsonSchema): z.ZodObject {
  const required = new Set((def.required ?? []) as string[])
  const names = Object.keys((def.properties ?? {}) as JsonSchema)
  return z.object(
    Object.fromEntries(
      names.map((name) => [name, required.has(name) ? z.unknown() : z.unknown().optional()])
    )
  )
}

function descriptionOf(name: string): string {
  return String(defs[name]?.description ?? '')
}

function redefined(
  name: string,
  props: z.ZodObject,
  component: View
): DefinedComponent<z.ZodObject> {
  return defineComponent({ name, props, description: descriptionOf(name), component })
}

function inSchemaOrder(name: string, props: z.ZodObject): z.ZodObject {
  const shape = props.shape as Record<string, z.ZodType>
  const required = new Set((defs[name].required ?? []) as string[])
  const names = Object.keys((defs[name].properties ?? {}) as JsonSchema)
  return z.object(
    Object.fromEntries(
      names.map((key) => [key, required.has(key) ? shape[key] : shape[key].optional()])
    )
  )
}

function solidPie(pie: View): View {
  return (renderProps) =>
    createElement(pie, { ...renderProps, props: { ...renderProps.props, variant: 'pie' } })
}

function build(): Library {
  const base = openuiChatLibrary
  const original = (name: string) => base.components[name] as DefinedComponent<z.ZodObject>
  const listItem = original('ListItem')
  const pieChart = original('PieChart')
  const extended = base.extend({
    components: {
      remove: Object.keys(base.components).filter((name) => !(name in defs)),
      override: [
        redefined('ListItem', listItem.props.omit({ image: true }), listItem.component as View),
        redefined('PieChart', pieChart.props, solidPie(pieChart.component as View)),
        redefined('Table', original('Table').props, TableView),
        ...['RadioItem', 'CheckBoxItem'].map((name) =>
          redefined(
            name,
            inSchemaOrder(name, original(name).props),
            original(name).component as View
          )
        ),
        redefined(
          'StepsItem',
          original('StepsItem').props,
          original('StepsItem').component as View
        ),
        ...Object.entries(CORGI_TEXT_VIEWS).map(([name, view]) =>
          redefined(name, original(name).props, view)
        ),
        ...SHOWN_AS_SUGGESTION_CHIPS.map((name) => redefined(name, original(name).props, nothing)),
      ],
      add: Object.entries(CORGI_CARDS).map(([name, view]) => ({
        component: redefined(name, argumentsOf(defs[name]), view),
        slots: CORGI_SLOTS,
      })),
    },
  })
  return createLibrary({ components: Object.values(extended.components), root: OPENUI_ROOT })
}

export const openUiLibrary = build()
