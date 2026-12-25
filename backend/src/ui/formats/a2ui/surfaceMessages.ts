import type { DecodeErrorCode, DecodeIssue } from '../types'

export type A2uiSurfaceResult =
  | { ok: true; messages: unknown[]; componentFailures?: DecodeIssue[] }
  | { ok: false; code: DecodeErrorCode; errors: string[]; issues?: DecodeIssue[] }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function a2uiComponentNames(messages: unknown[]): string[] {
  const names: string[] = []
  for (const message of messages) {
    if (!isObject(message)) continue
    for (const body of [message.createSurface, message.updateComponents]) {
      if (!isObject(body) || !Array.isArray(body.components)) continue
      for (const component of body.components) {
        if (isObject(component) && typeof component.component === 'string') {
          names.push(component.component)
        }
      }
    }
  }
  return names
}
