import type { DataContext } from '@a2ui/web_core/v1_0'
import { parseUiAction } from '@shared-ui/actions'
import type { UiActionValue } from '@shared-ui/actions'
import { safeHttpsUrl } from '@shared-ui/links'
import { actionName, actionValue } from '../../uiAction'
import type { UiIntent } from '../../uiAction'
import { isRecord, resolved, resolvedText } from './values'

function eventIntent(event: Record<string, unknown>, data: DataContext): UiIntent | undefined {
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

function callIntent(call: Record<string, unknown>, data: DataContext): UiIntent | undefined {
  if (call['@call'] !== 'openUrl' || !isRecord(call.args)) return undefined
  const url = safeHttpsUrl(resolved(call.args.url, data))
  return url ? { kind: 'link', url } : undefined
}

export function a2uiIntent(action: unknown, data: DataContext): UiIntent | undefined {
  if (!isRecord(action)) return undefined
  if (isRecord(action.event)) return eventIntent(action.event, data)
  if (isRecord(action.functionCall)) return callIntent(action.functionCall, data)
  return undefined
}
