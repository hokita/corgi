import type { z } from 'zod'
import type {
  DefinedComponent,
  Library,
  LibraryDefinition,
  PromptOptions,
} from '@openuidev/lang-core'
import type { UiComponent } from '../../providers/AIProvider'
import { componentGuides } from '../../core/renderTools'
import { DIAGRAM_RULES, SEQUENCE_RULES } from '../catalog'
import { blockGuidance } from './guidance'
import { nonNull, optionalNullables } from './jsonSchema'
import type { JsonSchema } from './jsonSchema'
import { OPENUI_LIBRARY_ROOT } from './openuiProgram'

export const OPENUI_CURATED_COMPONENTS: readonly string[] = [
  'Card',
  'CardHeader',
  'TextContent',
  'MarkDownRenderer',
  'Callout',
  'Separator',
  'Tabs',
  'TabItem',
  'Accordion',
  'AccordionItem',
  'Steps',
  'StepsItem',
  'Table',
  'Col',
  'BarChart',
  'LineChart',
  'PieChart',
  'Series',
  'Slice',
  'TagBlock',
  'Tag',
  'Icon',
  'ListBlock',
  'ListItem',
  'FollowUpBlock',
  'FollowUpItem',
  'Form',
  'FormControl',
  'Input',
  'TextArea',
  'Select',
  'SelectItem',
  'RadioGroup',
  'RadioItem',
  'CheckBoxGroup',
  'CheckBoxItem',
  'Slider',
  'Button',
  'Buttons',
]

export type CorgiOpenUIComponent = 'Diagram' | 'Sequence' | 'Flashcards'

const CORGI_COMPONENTS: Record<CorgiOpenUIComponent, UiComponent> = {
  Diagram: 'diagram',
  Sequence: 'sequence',
  Flashcards: 'flashcards',
}

const CORGI_RULES: Record<CorgiOpenUIComponent, readonly string[]> = {
  Diagram: DIAGRAM_RULES,
  Sequence: SEQUENCE_RULES,
  Flashcards: [],
}

export const OPENUI_CORGI_COMPONENTS = Object.keys(CORGI_COMPONENTS) as CorgiOpenUIComponent[]

export const OPENUI_LIBRARY_COMPONENTS: readonly string[] = [
  ...OPENUI_CURATED_COMPONENTS,
  ...OPENUI_CORGI_COMPONENTS,
]

const KEPT_NOTES: readonly string[] = [
  '- Pass sources on Card',
  '- Define EACH FormControl',
  '- NEVER nest Form inside Form.',
  '- Form requires explicit buttons.',
  '- rules is an optional object',
  '- The renderer shows error messages automatically',
  '- Use ListBlock with ListItem references',
  '- Use FollowUpBlock with FollowUpItem references',
  '- Clicking a FollowUpItem',
  '- Use Tabs to present alternative views',
]

const CORGI_SLOTS = ['Card.children', 'TabItem.content', 'AccordionItem.content']

export const OPENUI_LIBRARY_PROMPT_OPTIONS: PromptOptions = {
  preamble:
    'You can add UI to your chat reply with openui-lang, a declarative UI language, written in a fenced block.',
  inlineMode: false,
  toolCalls: false,
  bindings: false,
  editMode: false,
}

export interface OpenUILibraryKit {
  createLibrary<C>(definition: LibraryDefinition<C>): Required<Library<C>>
  defineComponent<T extends z.ZodObject, C>(config: {
    name: string
    props: T
    description: string
    component: C
  }): DefinedComponent<T, C>
  fromJSONSchema(schema: JsonSchema): z.ZodType
}

export function corgiComponentOf(name: string): UiComponent | undefined {
  return CORGI_COMPONENTS[name as CorgiOpenUIComponent]
}

export function corgiComponentSchema(name: CorgiOpenUIComponent): JsonSchema {
  return componentGuides([CORGI_COMPONENTS[name]])[0].schema
}

function limits(schema: JsonSchema, path: string, out: string[]): void {
  const { schema: inner } = nonNull(schema)
  if (typeof inner.maxLength === 'number') out.push(`${path} ≤${inner.maxLength} chars`)
  if (inner.type === 'array') {
    const min = typeof inner.minItems === 'number' ? inner.minItems : 0
    if (typeof inner.maxItems === 'number') out.push(`${path} ${min}–${inner.maxItems} items`)
    if (inner.items) limits(inner.items as JsonSchema, `${path}[]`, out)
  }
  for (const [name, prop] of Object.entries(
    (inner.properties ?? {}) as Record<string, JsonSchema>
  )) {
    limits(prop, path ? `${path}.${name}` : name, out)
  }
}

function limitsText(schema: JsonSchema, rules: readonly string[]): string {
  const out: string[] = []
  limits(schema, '', out)
  out.push(...rules)
  return out.length > 0 ? ` Limits: ${out.join('; ')}.` : ''
}

function corgiComponent<C>(
  kit: OpenUILibraryKit,
  name: CorgiOpenUIComponent,
  component: C
): DefinedComponent<z.ZodObject, C> {
  const guide = componentGuides([CORGI_COMPONENTS[name]])[0]
  return kit.defineComponent({
    name,
    props: kit.fromJSONSchema(optionalNullables(guide.schema)) as z.ZodObject,
    description: blockGuidance(guide.guidance) + limitsText(guide.schema, CORGI_RULES[name]),
    component,
  })
}

function withoutImage<C>(
  kit: OpenUILibraryKit,
  listItem: DefinedComponent<z.ZodObject, C>
): DefinedComponent<z.ZodObject, C> {
  return kit.defineComponent({
    name: listItem.name,
    props: listItem.props.omit({ image: true }),
    description: listItem.description.replace(/ and image/, ''),
    component: listItem.component,
  })
}

const OPTION_DESCRIPTION = 'description only when the label alone is unclear, ≤40 chars'

function descriptionLast<C>(
  kit: OpenUILibraryKit,
  item: DefinedComponent<z.ZodObject, C>
): DefinedComponent<z.ZodObject, C> {
  const shape = item.props.shape as Record<string, z.ZodType>
  const ordered = [...Object.keys(shape).filter((name) => name !== 'description'), 'description']
  return kit.defineComponent({
    name: item.name,
    props: item.props
      .pick({})
      .extend(
        Object.fromEntries(
          ordered.map((name) => [
            name,
            name === 'description' ? shape.description.optional() : shape[name],
          ])
        )
      ),
    description: OPTION_DESCRIPTION,
    component: item.component,
  })
}

const STEPS_ITEM_DESCRIPTION =
  'title (no number: the list numbers the steps) and details; put commands, paths and code in `backticks`'

function stepsItem<C>(
  kit: OpenUILibraryKit,
  item: DefinedComponent<z.ZodObject, C>
): DefinedComponent<z.ZodObject, C> {
  return kit.defineComponent({
    name: item.name,
    props: item.props,
    description: STEPS_ITEM_DESCRIPTION,
    component: item.component,
  })
}

export function curateOpenUILibrary<C>(
  base: Required<Library<C>>,
  corgi: Record<CorgiOpenUIComponent, C>,
  kit: OpenUILibraryKit
): Required<Library<C>> {
  const keep = new Set(OPENUI_CURATED_COMPONENTS)
  const component = (name: string) => base.components[name] as DefinedComponent<z.ZodObject, C>
  const extended = base.extend({
    components: {
      remove: Object.keys(base.components).filter((name) => !keep.has(name)),
      override: [
        withoutImage(kit, component('ListItem')),
        descriptionLast(kit, component('RadioItem')),
        descriptionLast(kit, component('CheckBoxItem')),
        stepsItem(kit, component('StepsItem')),
      ],
      add: OPENUI_CORGI_COMPONENTS.map((name) => ({
        component: corgiComponent(kit, name, corgi[name]),
        slots: CORGI_SLOTS,
      })),
    },
  })
  return kit.createLibrary<C>({
    components: Object.values(extended.components),
    componentGroups: (extended.componentGroups ?? []).map((group) => ({
      ...group,
      notes: (group.notes ?? []).filter((note) => KEPT_NOTES.some((kept) => note.startsWith(kept))),
    })),
    root: OPENUI_LIBRARY_ROOT,
  })
}
