import { z } from 'zod'
import type { UiComponent, UiItem } from '../providers/AIProvider'
import {
  UI_COMPONENT_VERSION,
  chartFallbackText,
  chartProps,
  diagramFallbackText,
  diagramProps,
  sequenceFallbackText,
  sequenceProps,
  tableFallbackText,
  tableProps,
  validateChart,
  validateDiagram,
  validateSequence,
  validateTable,
} from '../ui/catalog'
import type { Validation } from '../ui/catalog'
import { portableSchema } from '../ui/portableSchema'
import { MAX_UI_PARTS, MAX_UI_STORAGE_BYTES } from './limits'
import type { ToolCall, ToolSpec } from './model'
import { firestoreSize } from './storageSize'
import { uiFallbackText } from './parts'

const MAX_INVALID_CALLS = 2

interface RenderTool {
  component: UiComponent
  spec: ToolSpec
  needsData: boolean
  giveUp: string
  build(args: unknown): Validation<UiItem>
}

const RENDER_TABLE: RenderTool = {
  component: 'table',
  needsData: false,
  giveUp:
    'Do not call render_table again. Write the table as a markdown table in your reply instead.',
  spec: {
    name: 'render_table',
    description:
      'Show data to the user as a table. Use it instead of writing a markdown table when you present 4 or more rows or compare numbers across items. ' +
      'Cells are plain text or numbers; put units in the column label, for example "Rent (JPY)". ' +
      "After calling it, do not repeat the table's rows in your reply; at most add a short sentence about it.",
    inputSchema: portableSchema(z.toJSONSchema(tableProps)),
  },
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
}

const RENDER_CHART: RenderTool = {
  component: 'chart',
  needsData: true,
  giveUp: 'Do not call render_chart again. Describe the numbers in your reply instead.',
  spec: {
    name: 'render_chart',
    description:
      'Show numbers as a bar chart (compare items) or a line chart (change over x). ' +
      'Only chart numbers that a tool or web search returned earlier in this turn, or numbers the user wrote; never numbers from memory. ' +
      'After calling it, state the main takeaway in one or two sentences; do not repeat every value.',
    inputSchema: portableSchema(z.toJSONSchema(chartProps)),
  },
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
}

const RENDER_DIAGRAM: RenderTool = {
  component: 'diagram',
  needsData: false,
  giveUp:
    'Do not call render_diagram again. Describe the steps as a numbered list in your reply instead.',
  spec: {
    name: 'render_diagram',
    description:
      'Show a process as a flowchart (steps and decisions) or a state diagram (states and the events that move between them) when branches, loops or transitions matter. ' +
      "Explain; don't invent facts: if the user needs facts you don't know, search first. " +
      'Use short labels and at most 24 nodes; after calling it, add at most one or two sentences.',
    inputSchema: portableSchema(z.toJSONSchema(diagramProps)),
  },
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
}

const RENDER_SEQUENCE: RenderTool = {
  component: 'sequence',
  needsData: false,
  giveUp:
    'Do not call render_sequence again. List the messages as a numbered list in your reply instead.',
  spec: {
    name: 'render_sequence',
    description:
      'Show who sends what to whom, in order, as a sequence diagram: a request flow, a protocol or an API handshake. ' +
      "Explain; don't invent facts: if the user needs facts you don't know, search first. " +
      'Use 2-6 participants and short message labels; after calling it, add at most one or two sentences.',
    inputSchema: portableSchema(z.toJSONSchema(sequenceProps)),
  },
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
}

const RENDER_TOOLS: readonly RenderTool[] = [
  RENDER_TABLE,
  RENDER_CHART,
  RENDER_DIAGRAM,
  RENDER_SEQUENCE,
]

const NO_DATA =
  'No data for a chart: no tool or web search returned data earlier in this turn, and the user wrote no numbers.'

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
}

export interface RenderOutcome {
  result: Record<string, unknown>
  item?: UiItem
  fallbackText?: string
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
    if (!tool) return { result: { ok: false, errors: [`Unknown render tool ${call.name}.`] } }
    const name = tool.spec.name
    if (this.withdrawn(tool)) return { result: { ok: false, errors: [], next: tool.giveUp } }
    if (tool.needsData && !context.hasData) {
      return {
        result: {
          ok: false,
          errors: [NO_DATA],
          next: `Do not chart numbers from memory. Answer in text, or fetch the data first and then call ${name}.`,
        },
      }
    }
    const built = tool.build(call.args)
    if (!built.ok) {
      const invalid = (this.invalidCalls.get(name) ?? 0) + 1
      this.invalidCalls.set(name, invalid)
      const next =
        invalid >= MAX_INVALID_CALLS ? tool.giveUp : `Fix these errors and call ${name} once more.`
      return { result: { ok: false, errors: built.errors, next } }
    }
    const item = built.props
    const asPart = this.shown < this.maxParts
    const cost = storedCost(item, asPart)
    if (this.storedBytes + cost > MAX_UI_STORAGE_BYTES) {
      const left = Math.max(0, MAX_UI_STORAGE_BYTES - this.storedBytes)
      const what = tool.component
      return {
        result: {
          ok: false,
          errors: [
            `The ${what} is too large to show (${Math.ceil(cost / 1024)} KB; ${Math.floor(left / 1024)} KB left in this message).`,
          ],
          next: `Do not call ${name} for this data again. Summarise it in a few sentences or a short markdown table instead.`,
        },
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
