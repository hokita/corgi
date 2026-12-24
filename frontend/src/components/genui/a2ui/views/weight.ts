import type { CSSProperties } from 'react'

export function weightStyle(props: Record<string, unknown>): CSSProperties | undefined {
  const { weight } = props
  return typeof weight === 'number' && Number.isFinite(weight) && weight > 0
    ? { flexGrow: weight, flexBasis: 0, minWidth: 0 }
    : undefined
}
