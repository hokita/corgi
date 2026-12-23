import type { ActionEvent, ElementNode } from '@openuidev/react-lang'
import { MAX_ACTION_NAME_CHARS, parseUiAction } from '../../ui/actions'
import type { UiAction, UiActionValue } from '../../ui/actions'
import { safeHttpsUrl } from '../../ui/links'

export type OpenUiIntent = { kind: 'message'; action: UiAction } | { kind: 'link'; url: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fieldValue(value: unknown): UiActionValue | undefined {
  if (typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (Array.isArray(value)) {
    if (value.length === 1 && typeof value[0] === 'number') return fieldValue(value[0])
    return value.every((item) => typeof item === 'string' || typeof item === 'number')
      ? value.map(String)
      : undefined
  }
  if (isRecord(value) && Object.values(value).every((item) => typeof item === 'boolean')) {
    return Object.keys(value).filter((key) => value[key])
  }
  return undefined
}

function isElement(value: unknown): value is ElementNode {
  return isRecord(value) && value.type === 'element' && typeof value.typeName === 'string'
}

function elements(value: unknown, out: ElementNode[] = []): ElementNode[] {
  if (Array.isArray(value)) value.forEach((item) => elements(item, out))
  else if (isElement(value)) {
    out.push(value)
    elements(Object.values(value.props), out)
  } else if (isRecord(value)) elements(Object.values(value), out)
  return out
}

const CONTROLS = new Set(['Form', 'Button', 'FollowUpItem'])

export function hasControls(program: ElementNode | null | undefined): boolean {
  return elements(program).some(
    (node) =>
      CONTROLS.has(node.typeName) || (node.typeName === 'ListItem' && node.props.action != null)
  )
}

function defaultOf(field: ElementNode): unknown {
  const { props } = field
  if (field.typeName === 'RadioGroup' || field.typeName === 'Slider') return props.defaultValue
  if (field.typeName !== 'CheckBoxGroup') return undefined
  const checked = elements(props.items).filter(
    (item) => item.typeName === 'CheckBoxItem' && item.props.defaultChecked === true
  )
  return checked.length > 0 ? checked.map((item) => String(item.props.name)) : undefined
}

function formDefaults(program: ElementNode | null | undefined, formName: string) {
  const form = elements(program).find(
    (node) => node.typeName === 'Form' && node.props.name === formName
  )
  const values: Record<string, UiActionValue> = {}
  for (const field of elements(form?.props.fields)) {
    const value = fieldValue(defaultOf(field))
    if (typeof field.props.name === 'string' && value !== undefined)
      values[field.props.name] = value
  }
  return values
}

function formValues(
  event: ActionEvent,
  program: ElementNode | null | undefined
): Record<string, UiActionValue> {
  if (!event.formName) return {}
  const form = event.formState?.[event.formName]
  const values = formDefaults(program, event.formName)
  if (!isRecord(form)) return values
  for (const [name, field] of Object.entries(form)) {
    const value = isRecord(field) ? fieldValue(field.value) : undefined
    if (value !== undefined) values[name] = value
  }
  return values
}

function messageName(text: string): string {
  const name = text.trim()
  return name.length > MAX_ACTION_NAME_CHARS ? `${name.slice(0, MAX_ACTION_NAME_CHARS - 1)}…` : name
}

export function intentOf(
  event: ActionEvent,
  program?: ElementNode | null
): OpenUiIntent | undefined {
  if (event.type === 'open_url') {
    const url = safeHttpsUrl(event.params.url)
    return url ? { kind: 'link', url } : undefined
  }
  if (event.type !== 'continue_conversation') return undefined
  const parsed = parseUiAction({
    source: 'openui',
    name: messageName(event.humanFriendlyMessage),
    values: formValues(event, program),
  })
  return parsed.ok ? { kind: 'message', action: parsed.action } : undefined
}
