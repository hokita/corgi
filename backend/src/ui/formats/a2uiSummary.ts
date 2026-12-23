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
import {
  a2uiText,
  absolutePath,
  chargeA2uiText,
  enterA2uiEvaluation,
  lookup,
  pointer,
  startA2uiEvaluation,
  withA2uiValueBudget,
} from './a2ui/dynamicValues'
import type { A2uiEvaluation, A2uiScope } from './a2ui/dynamicValues'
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

function shown(value: unknown, scope: A2uiScope, ctx: A2uiEvaluation): string | undefined {
  const text = withA2uiValueBudget(ctx, (valueEvaluation) =>
    a2uiText(value, scope, valueEvaluation)
  )
  return text.trim() ? text : undefined
}

class Summary {
  readonly lines: SummaryLine[] = []

  constructor(
    private readonly components: Map<string, Json>,
    private readonly model: Json
  ) {}

  push(ctx: A2uiEvaluation, text: string | undefined, link = false): void {
    const kept = text ? chargeA2uiText(ctx, text) : ''
    if (kept) this.lines.push({ text: kept, link })
  }

  visit(id: string, scope: A2uiScope, parent: A2uiEvaluation): void {
    const component = this.components.get(id)
    const ctx = component ? enterA2uiEvaluation(parent) : undefined
    if (!component || !ctx) return
    const name = component.component as keyof typeof A2UI_SUMMARY_FIELDS
    const rule = A2UI_SUMMARY_FIELDS[name]
    if (rule === 'text') this.push(ctx, shown(component.text, scope, ctx))
    else if (rule === 'children') this.children(component.children, scope, ctx)
    else if (rule === 'child') this.visitId(component.child, scope, ctx)
    else if (rule === 'tabs') this.tabs(component.tabs, scope, ctx)
    else if (rule === 'button') this.button(component, scope, ctx)
    else if (rule === 'labelled') this.labelled(component, scope, ctx)
    else if (rule === 'label') this.push(ctx, shown(component.label, scope, ctx))
    else if (rule === 'choices') this.choices(component, scope, ctx)
    else if (rule === 'slider') this.slider(component, scope, ctx)
    else if (rule === 'corgi') this.push(ctx, CORGI_TEXT[name as CorgiA2uiComponent](component))
  }

  private visitId(id: unknown, scope: A2uiScope, ctx: A2uiEvaluation): void {
    if (typeof id === 'string') this.visit(id, scope, ctx)
  }

  private children(children: unknown, scope: A2uiScope, ctx: A2uiEvaluation): void {
    if (Array.isArray(children)) {
      children.forEach((id) => this.visitId(id, scope, ctx))
      return
    }
    if (!isObject(children) || typeof children.path !== 'string') return
    const path = absolutePath(scope, children.path)
    const items = lookup(this.model, pointer(path))
    if (!Array.isArray(items)) return
    items.forEach((_, i) =>
      this.visitId(children.componentId, { model: this.model, base: `${path}/${i}`, index: i }, ctx)
    )
  }

  private tabs(tabs: unknown, scope: A2uiScope, ctx: A2uiEvaluation): void {
    if (!Array.isArray(tabs)) return
    for (const tab of tabs) {
      if (!isObject(tab)) continue
      this.push(ctx, shown(tab.title, scope, ctx))
      this.visitId(tab.child, scope, ctx)
    }
  }

  private button(component: Json, scope: A2uiScope, ctx: A2uiEvaluation): void {
    const inner = new Summary(this.components, this.model)
    inner.visitId(component.child, scope, ctx)
    const label = inner.lines.map((line) => line.text).join(' ')
    const action = isObject(component.action) ? component.action.functionCall : undefined
    const args = isObject(action) && action['@call'] === 'openUrl' ? action.args : undefined
    const url = isObject(args)
      ? safeHttpsUrl(
          withA2uiValueBudget(ctx, (urlEvaluation) => a2uiText(args.url, scope, urlEvaluation))
        )
      : undefined
    if (url && label) this.push(ctx, `[${label.replace(/[[\]\\]/g, '\\$&')}](${url})`, true)
    else this.push(ctx, label)
  }

  private labelled(component: Json, scope: A2uiScope, ctx: A2uiEvaluation): void {
    const label = shown(component.label, scope, ctx)
    const value = shown(component.value, scope, ctx)
    this.push(ctx, label && value ? `${label}: ${value}` : (label ?? value))
  }

  private choices(component: Json, scope: A2uiScope, ctx: A2uiEvaluation): void {
    const options = Array.isArray(component.options) ? component.options : []
    const labels = options
      .map((option) => (isObject(option) ? shown(option.label, scope, ctx) : undefined))
      .filter((text): text is string => text !== undefined)
    const label = shown(component.label, scope, ctx)
    this.push(ctx, [...(label ? [label] : []), ...labels.map((text) => `- ${text}`)].join('\n'))
  }

  private slider(component: Json, scope: A2uiScope, ctx: A2uiEvaluation): void {
    const label = shown(component.label, scope, ctx)
    const value = shown(component.value, scope, ctx)
    const min = shown(component.min, scope, ctx) ?? '0'
    const max = shown(component.max, scope, ctx)
    const range = max ? ` (${min}–${max})` : ''
    this.push(ctx, label ? `${label}${value ? `: ${value}` : ''}${range}` : value)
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
  summary.visit('root', { model, base: '' }, startA2uiEvaluation())
  const lines = summary.lines
  return cappedSummary(lines.filter((line, i) => line.text !== lines[i - 1]?.text))
}
