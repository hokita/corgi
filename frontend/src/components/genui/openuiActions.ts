import type { ActionEvent } from '@openuidev/react-lang'
import { MAX_ACTION_NAME_CHARS, parseUiAction } from '../../ui/actions'
import type { UiAction, UiActionValue } from '../../ui/actions'
import { safeHttpsUrl } from '../../ui/links'

export type OpenUiIntent = { kind: 'message'; action: UiAction } | { kind: 'link'; url: string }

export function openUiLibraryEnabled(
  value: string | undefined = import.meta.env.VITE_GENUI_OPENUI_LIBRARY
): boolean {
  return value === 'chat'
}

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

function formValues(event: ActionEvent): Record<string, UiActionValue> {
  const form = event.formName ? event.formState?.[event.formName] : undefined
  if (!isRecord(form)) return {}
  const values: Record<string, UiActionValue> = {}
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

export function intentOf(event: ActionEvent): OpenUiIntent | undefined {
  if (event.type === 'open_url') {
    const url = safeHttpsUrl(event.params.url)
    return url ? { kind: 'link', url } : undefined
  }
  if (event.type !== 'continue_conversation') return undefined
  const parsed = parseUiAction({
    source: 'openui',
    name: messageName(event.humanFriendlyMessage),
    values: formValues(event),
  })
  return parsed.ok ? { kind: 'message', action: parsed.action } : undefined
}
