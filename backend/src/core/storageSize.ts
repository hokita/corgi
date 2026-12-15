const NUMBER_BYTES = 8

function stringSize(value: string): number {
  return Buffer.byteLength(value, 'utf8') + 1
}

export function firestoreSize(value: unknown): number {
  if (typeof value === 'string') return stringSize(value)
  if (typeof value === 'number') return NUMBER_BYTES
  if (typeof value === 'boolean' || value === null || value === undefined) return 1
  if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + firestoreSize(item), 0)
  if (typeof value === 'object') {
    return Object.entries(value).reduce(
      (sum, [key, item]) => sum + stringSize(key) + firestoreSize(item),
      0
    )
  }
  return 0
}
