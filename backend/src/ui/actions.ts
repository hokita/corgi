export const MAX_ACTION_BYTES = 4096
export const MAX_ACTION_NAME_CHARS = 80

export type UiActionSource = 'openui' | 'a2ui'
export type UiActionValue = string | number | boolean | string[]

export interface UiAction {
  source: UiActionSource
  name: string
  values: Record<string, UiActionValue>
}

export type ParsedUiAction =
  | { ok: true; action: UiAction }
  | { ok: false; tooLarge: boolean; error: string }

const SOURCES: readonly string[] = ['openui', 'a2ui']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isActionValue(value: unknown): value is UiActionValue {
  if (typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function invalid(error: string): ParsedUiAction {
  return { ok: false, tooLarge: false, error }
}

export function parseUiAction(value: unknown): ParsedUiAction {
  if (!isRecord(value)) return invalid('The action must be an object.')
  const { source, name, values } = value
  if (typeof source !== 'string' || !SOURCES.includes(source)) {
    return invalid('The action source must be openui or a2ui.')
  }
  if (typeof name !== 'string' || !name.trim() || name.length > MAX_ACTION_NAME_CHARS) {
    return invalid(`The action name must have 1-${MAX_ACTION_NAME_CHARS} characters.`)
  }
  if (!isRecord(values) || !Object.values(values).every(isActionValue)) {
    return invalid('Action values must be strings, numbers, booleans or lists of strings.')
  }
  const action: UiAction = {
    source: source as UiActionSource,
    name,
    values: values as Record<string, UiActionValue>,
  }
  if (new TextEncoder().encode(JSON.stringify(action)).length > MAX_ACTION_BYTES) {
    return {
      ok: false,
      tooLarge: true,
      error: `The action is larger than ${MAX_ACTION_BYTES} bytes.`,
    }
  }
  return { ok: true, action }
}

function valueText(value: UiActionValue): string {
  return Array.isArray(value) ? `[${value.join(', ')}]` : String(value)
}

export function formatActionMessage(action: UiAction): string {
  const pairs = Object.entries(action.values).map(([key, value]) => `${key}=${valueText(value)}`)
  return pairs.length > 0 ? `${action.name}: ${pairs.join(', ')}` : action.name
}
