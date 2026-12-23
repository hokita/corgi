import { componentGuides } from '../../core/renderTools'
import type { UiComponent } from '../../providers/AIProvider'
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
import { fillNulls } from './jsonSchema'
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

const CORGI_TEXT: Record<string, (props: Json) => string | undefined> = {
  Table: corgiText('table', validateTable, tableFallbackText),
  Chart: corgiText('chart', validateChart, chartFallbackText),
  Diagram: corgiText('diagram', validateDiagram, diagramFallbackText),
  Sequence: corgiText('sequence', validateSequence, sequenceFallbackText),
  Flashcards: corgiText('flashcards', validateFlashcards, flashcardsFallbackText),
}

function corgiText<T>(
  component: UiComponent,
  validate: (value: unknown) => Validation<T>,
  fallback: (props: T) => string
): (props: Json) => string | undefined {
  return (props) => {
    const own = Object.fromEntries(
      Object.entries(props).filter(
        ([key]) => key !== 'id' && key !== 'component' && !key.startsWith('@')
      )
    )
    const checked = validate(fillNulls(componentGuides([component])[0].schema, own))
    return checked.ok ? fallback(checked.props) : undefined
  }
}

const MAX_DEPTH = 24

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function pointer(path: string): string[] {
  return path
    .split('/')
    .filter(Boolean)
    .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))
}

function lookup(model: unknown, parts: string[]): unknown {
  let current = model
  for (const part of parts) {
    if (Array.isArray(current)) current = current[Number(part)]
    else if (isObject(current)) current = current[part]
    else return undefined
  }
  return current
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

interface Scope {
  model: Json
  base: string
}

function absolute(scope: Scope, path: string): string {
  return path.startsWith('/') ? path : `${scope.base}/${path}`
}

function scalar(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return undefined
}

function resolve(value: unknown, scope: Scope): unknown {
  if (!isObject(value)) return value
  if (typeof value['@path'] === 'string') {
    return lookup(scope.model, pointer(absolute(scope, value['@path'])))
  }
  if (typeof value['@call'] === 'string') return call(value, scope)
  return value
}

function call(value: Json, scope: Scope): unknown {
  const args = isObject(value.args) ? value.args : {}
  const name = value['@call']
  if (name === 'formatString') {
    const template = scalar(resolve(args.value, scope))
    return template?.replace(/\$\{([^}]*)\}/g, (_, path: string) => {
      return scalar(lookup(scope.model, pointer(absolute(scope, path.trim())))) ?? ''
    })
  }
  if (name === 'formatNumber' || name === 'formatCurrency' || name === 'formatDate') {
    return scalar(resolve(args.value, scope))
  }
  if (name === 'pluralize') return scalar(resolve(args.other, scope))
  return undefined
}

function shown(value: unknown, scope: Scope): string | undefined {
  const text = scalar(resolve(value, scope))
  return text?.trim() ? text : undefined
}

class Summary {
  readonly lines: SummaryLine[] = []

  constructor(
    private readonly components: Map<string, Json>,
    private readonly model: Json
  ) {}

  push(text: string | undefined, link = false): void {
    if (text) this.lines.push({ text, link })
  }

  visit(id: string, scope: Scope, depth: number): void {
    const component = this.components.get(id)
    if (!component || depth > MAX_DEPTH) return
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
    else if (rule === 'corgi') this.push(CORGI_TEXT[name]?.(component))
  }

  private visitId(id: unknown, scope: Scope, depth: number): void {
    if (typeof id === 'string') this.visit(id, scope, depth + 1)
  }

  private children(children: unknown, scope: Scope, depth: number): void {
    if (Array.isArray(children)) {
      children.forEach((id) => this.visitId(id, scope, depth))
      return
    }
    if (!isObject(children) || typeof children.path !== 'string') return
    const path = absolute(scope, children.path)
    const items = lookup(this.model, pointer(path))
    if (!Array.isArray(items)) return
    items.forEach((_, i) =>
      this.visitId(children.componentId, { model: this.model, base: `${path}/${i}` }, depth)
    )
  }

  private tabs(tabs: unknown, scope: Scope, depth: number): void {
    if (!Array.isArray(tabs)) return
    for (const tab of tabs) {
      if (!isObject(tab)) continue
      this.push(shown(tab.title, scope))
      this.visitId(tab.child, scope, depth)
    }
  }

  private button(component: Json, scope: Scope, depth: number): void {
    const inner = new Summary(this.components, this.model)
    inner.visitId(component.child, scope, depth)
    const label = inner.lines.map((line) => line.text).join(' ')
    const action = isObject(component.action) ? component.action.functionCall : undefined
    const args = isObject(action) && action['@call'] === 'openUrl' ? action.args : undefined
    const url = isObject(args) ? safeHttpsUrl(args.url) : undefined
    if (url && label) this.push(`[${label.replace(/[[\]\\]/g, '\\$&')}](${url})`, true)
    else this.push(label)
  }

  private labelled(component: Json, scope: Scope): void {
    const label = shown(component.label, scope)
    const value = shown(component.value, scope)
    this.push(label && value ? `${label}: ${value}` : (label ?? value))
  }

  private choices(component: Json, scope: Scope): void {
    const options = Array.isArray(component.options) ? component.options : []
    const labels = options
      .map((option) => (isObject(option) ? shown(option.label, scope) : undefined))
      .filter((text): text is string => text !== undefined)
    const label = shown(component.label, scope)
    this.push([...(label ? [label] : []), ...labels.map((text) => `- ${text}`)].join('\n'))
  }

  private slider(component: Json, scope: Scope): void {
    const label = shown(component.label, scope)
    const value = shown(component.value, scope)
    const min = scalar(component.min) ?? '0'
    const max = scalar(component.max)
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
