import type { ActionEvent, ElementNode } from '@openuidev/react-lang'
import { parseUiAction } from '@shared-ui/actions'
import type { UiActionValue } from '@shared-ui/actions'
import { safeHttpsUrl } from '@shared-ui/links'
import { actionName, actionValue } from './uiAction'
import type { UiIntent } from './uiAction'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fieldValue(value: unknown): UiActionValue | undefined {
  if (Array.isArray(value) && value.length === 1 && typeof value[0] === 'number') {
    return actionValue(value[0])
  }
  if (isRecord(value) && Object.values(value).every((item) => typeof item === 'boolean')) {
    return Object.keys(value).filter((key) => value[key])
  }
  return actionValue(value)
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

const CONTROLS = new Set(['Form', 'Button'])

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

export function intentOf(event: ActionEvent, program?: ElementNode | null): UiIntent | undefined {
  if (event.type === 'open_url') {
    const url = safeHttpsUrl(event.params.url)
    return url ? { kind: 'link', url } : undefined
  }
  if (event.type !== 'continue_conversation') return undefined
  const parsed = parseUiAction({
    source: 'openui',
    name: actionName(event.humanFriendlyMessage),
    values: formValues(event, program),
  })
  return parsed.ok ? { kind: 'message', action: parsed.action } : undefined
}
