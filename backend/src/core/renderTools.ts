import { z } from 'zod'
import type { RenderComponent, UiComponent, UiItem } from '../providers/AIProvider'
import {
  UI_COMPONENT_VERSION,
  chartFallbackText,
  chartProps,
  diagramFallbackText,
  diagramProps,
  flashcardsFallbackText,
  flashcardsProps,
  rulesText,
  sequenceFallbackText,
  sequenceProps,
  tableFallbackText,
  tableProps,
  validateChart,
  validateDiagram,
  validateFlashcards,
  validateSequence,
  validateTable,
} from '../ui/shared/catalog'
import type { Validation } from '../ui/shared/catalog'
import { portableSchema } from '../ui/portableSchema'
import { MAX_UI_PARTS, MAX_UI_STORAGE_BYTES } from './limits'
import type { ToolCall, ToolSpec } from './model'
import { firestoreSize } from './storageSize'
import { uiFallbackText } from './parts'
import { openUIComponentNames, openUISummary } from '../ui/formats/openuiProgram'
import { a2uiSummary } from '../ui/formats/a2uiSummary'
import { a2uiComponentNames } from '../ui/formats/a2ui/surfaceMessages'

const MAX_INVALID_CALLS = 2
const NO_DATA =
  'No data for a chart: no tool or web search returned data earlier in this turn, and the user wrote no numbers.'
const NO_STUDY_MATERIAL =
  'No material for flashcards: call get_english_mistakes first, or ask the user to paste what to study.'

interface Refusal {
  errors: string[]
  next: string
}

interface RenderToolDefinition {
  component: UiComponent
  name: string
  guidance: string
  toolNotes: string
  props: z.ZodType
  missingData(context: RenderContext): Refusal | undefined
  giveUp: string
  build(args: unknown): Validation<UiItem>
}

interface RenderTool extends RenderToolDefinition {
  spec: ToolSpec
}

function renderTool(definition: RenderToolDefinition): RenderTool {
  const guidance = definition.guidance + rulesText(definition.component)
  return {
    ...definition,
    guidance,
    spec: {
      name: definition.name,
      description: `${guidance} ${definition.toolNotes}`,
      inputSchema: portableSchema(z.toJSONSchema(definition.props)),
    },
  }
}

const RENDER_TABLE = renderTool({
  component: 'table',
  missingData: () => undefined,
  giveUp:
    'Do not call render_table again. Write the table as a markdown table in your reply instead.',
  name: 'render_table',
  toolNotes:
    'Cells cannot hold links: when links matter, list them after the table as markdown links. Fill the optional caption (for example the source and date) and column format; they improve the card.',
  guidance:
    'Show data to the user as a table. Use it instead of writing a markdown table when you present 4 or more rows or compare numbers across items. ' +
    'Cells are plain text or numbers; put units in the column label, for example "Rent (JPY)". ' +
    "After calling it, do not repeat the table's rows in your reply; at most add a short sentence about it.",
  props: tableProps,
  build(args) {
    const table = validateTable(args)
    if (!table.ok) return table
    return {
      ok: true,
      props: {
        type: 'ui',
        component: 'table',
        version: UI_COMPONENT_VERSION,
        props: table.props,
        fallbackText: tableFallbackText(table.props),
      },
    }
  },
})

const RENDER_CHART = renderTool({
  component: 'chart',
  missingData: (context) =>
    context.hasData
      ? undefined
      : {
          errors: [NO_DATA],
          next: 'Do not chart numbers from memory. Answer in text, or fetch the data first and then call render_chart.',
        },
  giveUp: 'Do not call render_chart again. Describe the numbers in your reply instead.',
  name: 'render_chart',
  toolNotes: 'Fill the optional yLabel and unit; they improve the card.',
  guidance:
    'Show numbers as a bar chart (compare items) or a line chart (change over x). ' +
    'Only chart numbers that a tool or web search returned earlier in this turn, or numbers the user wrote; never numbers from memory. ' +
    'After calling it, state the main takeaway in one or two sentences; do not repeat every value.',
  props: chartProps,
  build(args) {
    const chart = validateChart(args)
    if (!chart.ok) return chart
    return {
      ok: true,
      props: {
        type: 'ui',
        component: chart.props.kind === 'bar' ? 'bar_chart' : 'line_chart',
        version: UI_COMPONENT_VERSION,
        props: chart.props,
        fallbackText: chartFallbackText(chart.props),
      },
    }
  },
})

const RENDER_DIAGRAM = renderTool({
  component: 'diagram',
  missingData: () => undefined,
  giveUp:
    'Do not call render_diagram again. Describe the steps as a numbered list in your reply instead.',
  name: 'render_diagram',
  toolNotes: 'Fill the optional edge labels and caption; they improve the card.',
  guidance:
    'Show a process as a flowchart (steps and decisions) or a state diagram (states and the events that move between them) when branches, loops or transitions matter. ' +
    "Explain; don't invent facts: if the user needs facts you don't know, search first. " +
    'Use short labels and at most 24 nodes; after calling it, add at most one or two sentences.',
  props: diagramProps,
  build(args) {
    const diagram = validateDiagram(args)
    if (!diagram.ok) return diagram
    return {
      ok: true,
      props: {
        type: 'ui',
        component: diagram.props.kind === 'state' ? 'state_diagram' : 'flowchart',
        version: UI_COMPONENT_VERSION,
        props: diagram.props,
        fallbackText: diagramFallbackText(diagram.props),
      },
    }
  },
})

const RENDER_SEQUENCE = renderTool({
  component: 'sequence',
  missingData: () => undefined,
  giveUp:
    'Do not call render_sequence again. List the messages as a numbered list in your reply instead.',
  name: 'render_sequence',
  toolNotes: 'Fill the optional caption; it improves the card.',
  guidance:
    'Show who sends what to whom, in order, as a sequence diagram: a request flow, a protocol or an API handshake. ' +
    "Explain; don't invent facts: if the user needs facts you don't know, search first. " +
    'Use 2-6 participants and short message labels; after calling it, add at most one or two sentences.',
  props: sequenceProps,
  build(args) {
    const sequence = validateSequence(args)
    if (!sequence.ok) return sequence
    return {
      ok: true,
      props: {
        type: 'ui',
        component: 'sequence_diagram',
        version: UI_COMPONENT_VERSION,
        props: sequence.props,
        fallbackText: sequenceFallbackText(sequence.props),
      },
    }
  },
})

const RENDER_FLASHCARDS = renderTool({
  component: 'flashcards',
  missingData: (context) =>
    context.studyMaterial
      ? undefined
      : {
          errors: [NO_STUDY_MATERIAL],
          next: 'Do not make flashcards from memory. Call get_english_mistakes first, or ask the user to paste what to study.',
        },
  giveUp:
    'Do not call render_flashcards again. List the cards as a numbered list in your reply instead.',
  name: 'render_flashcards',
  toolNotes: 'Fill the optional note and tag on each card; they improve the card.',
  guidance:
    'Show study flashcards the user can flip and mark as known. Only use material from get_english_mistakes called earlier in this turn, or material the user pasted; never cards from memory. ' +
    'For saved mistakes, use the saved sentence verbatim as the front with the mistake blanked as ___, the correction as the back, and what the user wrote and when as the note. ' +
    'After calling it, add at most one sentence.',
  props: flashcardsProps,
  build(args) {
    const deck = validateFlashcards(args)
    if (!deck.ok) return deck
    return {
      ok: true,
      props: {
        type: 'ui',
        component: 'flashcards',
        version: UI_COMPONENT_VERSION,
        props: deck.props,
        fallbackText: flashcardsFallbackText(deck.props),
      },
    }
  },
})

const RENDER_TOOLS: readonly RenderTool[] = [
  RENDER_TABLE,
  RENDER_CHART,
  RENDER_DIAGRAM,
  RENDER_SEQUENCE,
  RENDER_FLASHCARDS,
]

const PROGRAM_COMPONENTS: Record<string, UiComponent> = {
  Diagram: 'diagram',
  Sequence: 'sequence',
  Flashcards: 'flashcards',
}

function programRefusal(source: string, context: RenderContext): Refusal | undefined {
  for (const name of new Set(openUIComponentNames(source))) {
    const tool = RENDER_TOOLS.find((t) => t.component === PROGRAM_COMPONENTS[name])
    const missing = tool?.missingData(context)
    if (missing) return missing
  }
  return undefined
}

const SURFACE_COMPONENTS: Record<string, UiComponent> = {
  Table: 'table',
  Chart: 'chart',
  ...PROGRAM_COMPONENTS,
}

function surfaceRefusal(messages: unknown[], context: RenderContext): Refusal | undefined {
  for (const name of new Set(a2uiComponentNames(messages))) {
    const tool = RENDER_TOOLS.find((t) => t.component === SURFACE_COMPONENTS[name])
    const missing = tool?.missingData(context)
    if (missing) return missing
  }
  return undefined
}

function enabledTools(components: UiComponent[]): RenderTool[] {
  return RENDER_TOOLS.filter((tool) => components.includes(tool.component))
}

export function renderToolSpecs(components: UiComponent[]): ToolSpec[] {
  return enabledTools(components).map((tool) => tool.spec)
}

function storedCost(item: UiItem, asPart: boolean): number {
  const inContent = Buffer.byteLength(uiFallbackText(item.fallbackText), 'utf8')
  const inParts = asPart ? firestoreSize(item) : firestoreSize(item.fallbackText)
  return inContent + inParts
}

export interface RenderContext {
  hasData: boolean
  studyMaterial?: boolean
}

export type RenderFailure = 'invalid' | 'refused' | 'over_budget' | 'unknown_component'

export interface RenderOutcome {
  result: Record<string, unknown>
  item?: UiItem
  fallbackText?: string
  failure?: RenderFailure
  overflow?: true
}

export interface ComponentGuide {
  component: UiComponent
  guidance: string
  schema: Record<string, unknown>
}

export function componentGuides(components: UiComponent[]): ComponentGuide[] {
  return enabledTools(components).map((tool) => ({
    component: tool.component,
    guidance: tool.guidance,
    schema: z.toJSONSchema(tool.props) as Record<string, unknown>,
  }))
}

export class RenderSession {
  private shown = 0
  private storedBytes = 0
  private readonly invalidCalls = new Map<string, number>()

  constructor(
    private readonly components: UiComponent[],
    private readonly maxParts = MAX_UI_PARTS
  ) {}

  get tools(): ToolSpec[] {
    return enabledTools(this.components)
      .filter((tool) => !this.withdrawn(tool))
      .map((tool) => tool.spec)
  }

  handles(name: string): boolean {
    return this.tool(name) !== undefined
  }

  handle(call: ToolCall, context: RenderContext = { hasData: false }): RenderOutcome {
    const tool = this.tool(call.name)
    if (!tool) {
      return {
        result: { ok: false, errors: [`Unknown render tool ${call.name}.`] },
        failure: 'unknown_component',
      }
    }
    if (this.withdrawn(tool)) {
      return { result: { ok: false, errors: [], next: tool.giveUp }, failure: 'invalid' }
    }
    return this.accept(tool.component, call.args, context)
  }

  accept(component: RenderComponent, args: unknown, context: RenderContext): RenderOutcome {
    if (component === 'openui') return this.acceptOpenUI(args, context)
    if (component === 'a2ui') return this.acceptA2UI(args, context)
    const tool = enabledTools(this.components).find((t) => t.component === component)
    if (!tool) {
      return {
        result: { ok: false, errors: [`Unknown component ${component}.`] },
        failure: 'unknown_component',
      }
    }
    const name = tool.spec.name
    const missing = tool.missingData(context)
    if (missing) return { result: { ok: false, ...missing }, failure: 'refused' }
    const built = tool.build(args)
    if (!built.ok) {
      const invalid = (this.invalidCalls.get(name) ?? 0) + 1
      this.invalidCalls.set(name, invalid)
      const next =
        invalid >= MAX_INVALID_CALLS ? tool.giveUp : `Fix these errors and call ${name} once more.`
      return { result: { ok: false, errors: built.errors, next }, failure: 'invalid' }
    }
    return this.keep(built.props, tool.component, `Do not call ${name} for this data again.`)
  }

  private acceptOpenUI(args: unknown, context: RenderContext): RenderOutcome {
    const source = (args as { source?: unknown } | null)?.source
    if (typeof source !== 'string') {
      return { result: { ok: false, errors: ['The program has no source.'] }, failure: 'invalid' }
    }
    const missing = programRefusal(source, context)
    if (missing) return { result: { ok: false, ...missing }, failure: 'refused' }
    const item: UiItem = {
      type: 'ui',
      component: 'openui',
      version: UI_COMPONENT_VERSION,
      props: { source },
      fallbackText: openUISummary(source),
    }
    return this.keep(item, 'card', 'Do not show this as a card again.')
  }

  private acceptA2UI(args: unknown, context: RenderContext): RenderOutcome {
    const messages = (args as { messages?: unknown } | null)?.messages
    if (!Array.isArray(messages)) {
      return { result: { ok: false, errors: ['The surface has no messages.'] }, failure: 'invalid' }
    }
    const missing = surfaceRefusal(messages, context)
    if (missing) return { result: { ok: false, ...missing }, failure: 'refused' }
    const item: UiItem = {
      type: 'ui',
      component: 'a2ui',
      version: UI_COMPONENT_VERSION,
      props: { messages },
      fallbackText: a2uiSummary(messages),
    }
    return this.keep(item, 'card', 'Do not show this as a card again.')
  }

  private keep(item: UiItem, what: string, stop: string): RenderOutcome {
    const asPart = this.shown < this.maxParts
    const cost = storedCost(item, asPart)
    if (this.storedBytes + cost > MAX_UI_STORAGE_BYTES) {
      const left = Math.max(0, MAX_UI_STORAGE_BYTES - this.storedBytes)
      return {
        result: {
          ok: false,
          errors: [
            `The ${what} is too large to show (${Math.ceil(cost / 1024)} KB; ${Math.floor(left / 1024)} KB left in this message).`,
          ],
          next: `${stop} Summarise it in a few sentences or a short markdown table instead.`,
        },
        failure: 'over_budget',
      }
    }
    this.storedBytes += cost
    if (!asPart) {
      return {
        result: {
          ok: true,
          next: `This message already shows ${this.maxParts} tables, charts or diagrams, so this one was shown as text.`,
        },
        fallbackText: item.fallbackText,
        overflow: true,
      }
    }
    this.shown++
    return { result: { ok: true }, item }
  }

  private tool(name: string): RenderTool | undefined {
    return enabledTools(this.components).find((tool) => tool.spec.name === name)
  }

  private withdrawn(tool: RenderTool): boolean {
    return (this.invalidCalls.get(tool.spec.name) ?? 0) >= MAX_INVALID_CALLS
  }
}
