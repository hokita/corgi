import { useState } from 'react'
import type { DataContext } from '@a2ui/web_core/v1_0'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function resolved(value: unknown, data: DataContext): unknown {
  try {
    return data.resolveDynamicValue(value)
  } catch {
    return undefined
  }
}

export function resolvedText(value: unknown, data: DataContext): string {
  const result = resolved(value, data)
  if (typeof result === 'string') return result
  if (typeof result === 'number' || typeof result === 'boolean') return String(result)
  return ''
}

export function boundPath(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined
  const path = value['@path'] ?? value.path
  return typeof path === 'string' && Object.keys(value).length === 1 ? path : undefined
}

export function useBinding<T>(
  value: unknown,
  data: DataContext,
  coerce: (raw: unknown) => T
): [T, (next: T) => void] {
  const path = boundPath(value)
  const [local, setLocal] = useState<T>(() => coerce(resolved(value, data)))
  if (path === undefined) return [local, setLocal]
  return [coerce(resolved(value, data)), (next: T) => data.set(path, next)]
}

export { isRecord }
