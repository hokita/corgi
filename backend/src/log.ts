type Fields = Record<string, unknown>
type Severity = 'INFO' | 'WARNING' | 'ERROR'

function serializable(value: unknown): unknown {
  if (!(value instanceof Error)) return value
  return { name: value.name, message: value.message, stack: value.stack }
}

function write(severity: Severity, event: string, fields: Fields): void {
  const entries = Object.entries(fields).map(([key, value]) => [key, serializable(value)])
  const line = JSON.stringify({ severity, event, ...Object.fromEntries(entries) })
  if (severity === 'INFO') console.log(line)
  else console.error(line)
}

export const log = {
  info: (event: string, fields: Fields = {}) => write('INFO', event, fields),
  warn: (event: string, fields: Fields = {}) => write('WARNING', event, fields),
  error: (event: string, fields: Fields = {}) => write('ERROR', event, fields),
}
