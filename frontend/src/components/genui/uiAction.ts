import { MAX_ACTION_NAME_CHARS } from '@shared-ui/actions'
import type { UiAction, UiActionValue } from '@shared-ui/actions'

export type UiIntent = { kind: 'message'; action: UiAction } | { kind: 'link'; url: string }

export function actionValue(value: unknown): UiActionValue | undefined {
  if (typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (
    Array.isArray(value) &&
    value.every((item) => typeof item === 'string' || typeof item === 'number')
  ) {
    return value.map(String)
  }
  return undefined
}

export function actionName(text: string): string {
  const name = text.trim()
  return name.length > MAX_ACTION_NAME_CHARS ? `${name.slice(0, MAX_ACTION_NAME_CHARS - 1)}…` : name
}
