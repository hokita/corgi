import { z } from 'zod'
import type { UiComponent, UiItem } from '../providers/AIProvider'
import { UI_COMPONENT_VERSION, tableFallbackText, tableProps, validateTable } from '../ui/catalog'
import { portableSchema } from '../ui/portableSchema'
import { MAX_UI_PARTS } from './limits'
import type { ToolCall, ToolSpec } from './model'

const RENDER_TABLE = 'render_table'
const MAX_INVALID_CALLS = 2

const RENDER_TABLE_SPEC: ToolSpec = {
  name: RENDER_TABLE,
  description:
    'Show data to the user as a table. Use it instead of writing a markdown table when you present 4 or more rows or compare numbers across items. ' +
    'Cells are plain text or numbers; put units in the column label, for example "Rent (JPY)". ' +
    "After calling it, do not repeat the table's rows in your reply; at most add a short sentence about it.",
  inputSchema: portableSchema(z.toJSONSchema(tableProps)),
}

const RETRY = `Fix these errors and call ${RENDER_TABLE} once more.`
const GIVE_UP = `Do not call ${RENDER_TABLE} again. Write the table as a markdown table in your reply instead.`

export function renderToolSpecs(components: UiComponent[]): ToolSpec[] {
  return components.includes('table') ? [RENDER_TABLE_SPEC] : []
}

export interface RenderOutcome {
  result: Record<string, unknown>
  item?: UiItem
  fallbackText?: string
}

export class RenderSession {
  private shown = 0
  private invalidCalls = 0

  constructor(
    private readonly components: UiComponent[],
    private readonly maxParts = MAX_UI_PARTS
  ) {}

  get tools(): ToolSpec[] {
    return this.invalidCalls >= MAX_INVALID_CALLS ? [] : renderToolSpecs(this.components)
  }

  handles(name: string): boolean {
    return renderToolSpecs(this.components).some((spec) => spec.name === name)
  }

  handle(call: ToolCall): RenderOutcome {
    if (this.invalidCalls >= MAX_INVALID_CALLS) {
      return { result: { ok: false, errors: [], next: GIVE_UP } }
    }
    const validation = validateTable(call.args)
    if (!validation.ok) {
      this.invalidCalls++
      const next = this.invalidCalls >= MAX_INVALID_CALLS ? GIVE_UP : RETRY
      return { result: { ok: false, errors: validation.errors, next } }
    }
    const fallbackText = tableFallbackText(validation.props)
    if (this.shown >= this.maxParts) {
      return {
        result: {
          ok: true,
          next: `This message already shows ${this.maxParts} tables or charts, so this one was shown as a markdown table.`,
        },
        fallbackText,
      }
    }
    this.shown++
    return {
      result: { ok: true },
      item: {
        type: 'ui',
        component: 'table',
        version: UI_COMPONENT_VERSION,
        props: validation.props,
        fallbackText,
      },
    }
  }
}
