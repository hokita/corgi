import type { DataContext } from '@a2ui/web_core/v1_0'
import { MAX_ACTION_NAME_CHARS, parseUiAction } from '../../../../ui/actions'
import type { UiAction, UiActionValue } from '../../../../ui/actions'
import { safeHttpsUrl } from '../../../../ui/links'
import { isRecord, resolved, resolvedText } from './values'

export type A2uiIntent = { kind: 'message'; action: UiAction } | { kind: 'link'; url: string }

function actionValue(value: unknown): UiActionValue | undefined {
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

function actionName(text: string): string {
  const name = text.trim()
  return name.length > MAX_ACTION_NAME_CHARS ? `${name.slice(0, MAX_ACTION_NAME_CHARS - 1)}…` : name
}

function eventIntent(event: Record<string, unknown>, data: DataContext): A2uiIntent | undefined {
  const context = isRecord(event.context) ? event.context : {}
  const values: Record<string, UiActionValue> = {}
  for (const [key, value] of Object.entries(context)) {
    const result = actionValue(resolved(value, data))
    if (result !== undefined) values[key] = result
  }
  const label = resolvedText(event.userMessage, data) || resolvedText(event.name, data)
  const parsed = parseUiAction({ source: 'a2ui', name: actionName(label), values })
  return parsed.ok ? { kind: 'message', action: parsed.action } : undefined
}

function callIntent(call: Record<string, unknown>, data: DataContext): A2uiIntent | undefined {
  if (call['@call'] !== 'openUrl' || !isRecord(call.args)) return undefined
  const url = safeHttpsUrl(resolved(call.args.url, data))
  return url ? { kind: 'link', url } : undefined
}

export function a2uiIntent(action: unknown, data: DataContext): A2uiIntent | undefined {
  if (!isRecord(action)) return undefined
  if (isRecord(action.event)) return eventIntent(action.event, data)
  if (isRecord(action.functionCall)) return callIntent(action.functionCall, data)
  return undefined
}
