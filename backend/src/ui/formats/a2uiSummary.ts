import {
  chartFallbackText,
  diagramFallbackText,
  flashcardsFallbackText,
  sequenceFallbackText,
  tableFallbackText,
  validateChart,
  validateDiagram,
  validateFlashcards,
  validateSequence,
  validateTable,
} from '../catalog'
import type { Validation } from '../catalog'
import { safeHttpsUrl } from '../links'
import type { A2uiBasicComponent, CorgiA2uiComponent } from './a2uiAgentCatalog'
import { corgiA2uiProps } from './a2ui/corgiComponents'
import { a2uiText, absolutePath, lookup, pointer } from './a2ui/dynamicValues'
import type { A2uiScope } from './a2ui/dynamicValues'
import { cappedSummary } from './openuiProgram'
import type { SummaryLine } from './openuiProgram'

type Json = Record<string, unknown>

type SummaryRule =
  | 'text'
  | 'children'
  | 'child'
  | 'tabs'
  | 'button'
  | 'labelled'
  | 'label'
  | 'choices'
  | 'slider'
  | 'none'
  | 'corgi'

export const A2UI_SUMMARY_FIELDS: Record<A2uiBasicComponent | CorgiA2uiComponent, SummaryRule> = {
  Text: 'text',
  Icon: 'none',
  Row: 'children',
  Column: 'children',
  List: 'children',
  Card: 'child',
  Tabs: 'tabs',
  Divider: 'none',
  Button: 'button',
  TextField: 'labelled',
  CheckBox: 'label',
  ChoicePicker: 'choices',
  Slider: 'slider',
  DateTimeInput: 'labelled',
  Table: 'corgi',
  Chart: 'corgi',
  Diagram: 'corgi',
  Sequence: 'corgi',
  Flashcards: 'corgi',
}

const CORGI_TEXT: Record<CorgiA2uiComponent, (component: Json) => string | undefined> = {
  Table: corgiText('Table', validateTable, tableFallbackText),
  Chart: corgiText('Chart', validateChart, chartFallbackText),
  Diagram: corgiText('Diagram', validateDiagram, diagramFallbackText),
  Sequence: corgiText('Sequence', validateSequence, sequenceFallbackText),
  Flashcards: corgiText('Flashcards', validateFlashcards, flashcardsFallbackText),
}

function corgiText<T>(
  name: CorgiA2uiComponent,
  validate: (value: unknown) => Validation<T>,
  fallback: (props: T) => string
): (component: Json) => string | undefined {
  return (component) => {
    const checked = validate(corgiA2uiProps(name, component))
    return checked.ok ? fallback(checked.props) : undefined
  }
}

const MAX_DEPTH = 24
export const MAX_A2UI_SUMMARY_VISITS = 2000

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assign(model: Json, path: string | undefined, value: unknown): Json {
  const parts = pointer(path ?? '/')
  if (parts.length === 0) return isObject(value) ? { ...value } : model
  let current: Json = model
  for (const part of parts.slice(0, -1)) {
    if (!isObject(current[part])) current[part] = {}
    current = current[part] as Json
  }
  current[parts[parts.length - 1]] = value
  return model
}

function shown(value: unknown, scope: A2uiScope): string | undefined {
  const text = a2uiText(value, scope)
  return text.trim() ? text : undefined
}

class Summary {
  readonly lines: SummaryLine[] = []

  constructor(
    private readonly components: Map<string, Json>,
    private readonly model: Json,
    private readonly budget = { visits: MAX_A2UI_SUMMARY_VISITS }
  ) {}

  push(text: string | undefined, link = false): void {
    if (text) this.lines.push({ text, link })
  }

  visit(id: string, scope: A2uiScope, depth: number): void {
    const component = this.components.get(id)
    if (!component || depth > MAX_DEPTH || this.budget.visits <= 0) return
    this.budget.visits -= 1
    const name = component.component as keyof typeof A2UI_SUMMARY_FIELDS
    const rule = A2UI_SUMMARY_FIELDS[name]
    if (rule === 'text') this.push(shown(component.text, scope))
    else if (rule === 'children') this.children(component.children, scope, depth)
    else if (rule === 'child') this.visitId(component.child, scope, depth)
    else if (rule === 'tabs') this.tabs(component.tabs, scope, depth)
    else if (rule === 'button') this.button(component, scope, depth)
    else if (rule === 'labelled') this.labelled(component, scope)
    else if (rule === 'label') this.push(shown(component.label, scope))
    else if (rule === 'choices') this.choices(component, scope)
    else if (rule === 'slider') this.slider(component, scope)
    else if (rule === 'corgi') this.push(CORGI_TEXT[name as CorgiA2uiComponent](component))
  }

  private visitId(id: unknown, scope: A2uiScope, depth: number): void {
    if (typeof id === 'string') this.visit(id, scope, depth + 1)
  }

  private children(children: unknown, scope: A2uiScope, depth: number): void {
    if (Array.isArray(children)) {
      children.forEach((id) => this.visitId(id, scope, depth))
      return
    }
    if (!isObject(children) || typeof children.path !== 'string') return
    const path = absolutePath(scope, children.path)
    const items = lookup(this.model, pointer(path))
    if (!Array.isArray(items)) return
    items.forEach((_, i) =>
      this.visitId(
        children.componentId,
        { model: this.model, base: `${path}/${i}`, index: i },
        depth
      )
    )
  }

  private tabs(tabs: unknown, scope: A2uiScope, depth: number): void {
    if (!Array.isArray(tabs)) return
    for (const tab of tabs) {
      if (!isObject(tab)) continue
      this.push(shown(tab.title, scope))
      this.visitId(tab.child, scope, depth)
    }
  }

  private button(component: Json, scope: A2uiScope, depth: number): void {
    const inner = new Summary(this.components, this.model, this.budget)
    inner.visitId(component.child, scope, depth)
    const label = inner.lines.map((line) => line.text).join(' ')
    const action = isObject(component.action) ? component.action.functionCall : undefined
    const args = isObject(action) && action['@call'] === 'openUrl' ? action.args : undefined
    const url = isObject(args) ? safeHttpsUrl(a2uiText(args.url, scope)) : undefined
    if (url && label) this.push(`[${label.replace(/[[\]\\]/g, '\\$&')}](${url})`, true)
    else this.push(label)
  }

  private labelled(component: Json, scope: A2uiScope): void {
    const label = shown(component.label, scope)
    const value = shown(component.value, scope)
    this.push(label && value ? `${label}: ${value}` : (label ?? value))
  }

  private choices(component: Json, scope: A2uiScope): void {
    const options = Array.isArray(component.options) ? component.options : []
    const labels = options
      .map((option) => (isObject(option) ? shown(option.label, scope) : undefined))
      .filter((text): text is string => text !== undefined)
    const label = shown(component.label, scope)
    this.push([...(label ? [label] : []), ...labels.map((text) => `- ${text}`)].join('\n'))
  }

  private slider(component: Json, scope: A2uiScope): void {
    const label = shown(component.label, scope)
    const value = shown(component.value, scope)
    const min = shown(component.min, scope) ?? '0'
    const max = shown(component.max, scope)
    const range = max ? ` (${min}–${max})` : ''
    this.push(label ? `${label}${value ? `: ${value}` : ''}${range}` : value)
  }
}

function surfaceOf(messages: unknown[]): { components: Map<string, Json>; model: Json } {
  const components = new Map<string, Json>()
  let model: Json = {}
  for (const message of messages) {
    if (!isObject(message)) continue
    const create = message.createSurface
    const update = message.updateComponents
    const data = message.updateDataModel
    for (const body of [create, update]) {
      if (!isObject(body) || !Array.isArray(body.components)) continue
      for (const component of body.components) {
        if (isObject(component) && typeof component.id === 'string') {
          components.set(component.id, component)
        }
      }
    }
    if (isObject(create) && isObject(create.dataModel)) model = structuredClone(create.dataModel)
    if (isObject(data)) {
      model = assign(model, typeof data.path === 'string' ? data.path : undefined, data.value)
    }
  }
  return { components, model }
}

export function a2uiSummary(messages: unknown[]): string {
  const { components, model } = surfaceOf(messages)
  const summary = new Summary(components, model)
  summary.visit('root', { model, base: '' }, 1)
  const lines = summary.lines
  return cappedSummary(lines.filter((line, i) => line.text !== lines[i - 1]?.text))
}
