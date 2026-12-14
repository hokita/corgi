import type { JsonSchema, JsonSchemaType } from '../core/model'

const TYPES: readonly JsonSchemaType[] = [
  'object',
  'array',
  'string',
  'number',
  'integer',
  'boolean',
  'null',
]
const COUNTS = ['minItems', 'maxItems', 'minLength', 'maxLength'] as const
const IGNORED = new Set(['$schema'])

class UnportableSchemaError extends Error {
  constructor(keyword: string, path: string) {
    super(`JSON Schema keyword "${keyword}" at ${path || '/'} is outside the portable subset`)
    this.name = 'UnportableSchemaError'
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isType(value: unknown): value is JsonSchemaType {
  return TYPES.some((type) => type === value)
}

function convertType(value: unknown, path: string): JsonSchemaType | JsonSchemaType[] {
  if (isType(value)) return value
  if (Array.isArray(value) && value.length > 0 && value.every(isType)) return value
  throw new UnportableSchemaError('type', path)
}

function convertEnum(value: unknown, path: string): Array<string | number> {
  if (!Array.isArray(value)) throw new UnportableSchemaError('enum', path)
  return value.map((option) => {
    if (typeof option === 'string' || typeof option === 'number') return option
    throw new UnportableSchemaError('enum', path)
  })
}

function convertStrings(value: unknown, keyword: string, path: string): string[] {
  if (!Array.isArray(value)) throw new UnportableSchemaError(keyword, path)
  return value.map((entry) => {
    if (typeof entry === 'string') return entry
    throw new UnportableSchemaError(keyword, path)
  })
}

function convertCount(value: unknown, keyword: string, path: string): number {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return value
  throw new UnportableSchemaError(keyword, path)
}

function convertNode(input: unknown, path: string): JsonSchema {
  if (!isRecord(input)) throw new UnportableSchemaError('schema', path)
  const schema: JsonSchema = {}
  for (const [keyword, value] of Object.entries(input)) {
    if (IGNORED.has(keyword)) continue
    if (keyword === 'type') schema.type = convertType(value, path)
    else if (keyword === 'description' && typeof value === 'string') schema.description = value
    else if (keyword === 'enum') schema.enum = convertEnum(value, path)
    else if (keyword === 'required') schema.required = convertStrings(value, keyword, path)
    else if (keyword === 'additionalProperties' && value === false) {
      schema.additionalProperties = false
    } else if (keyword === 'items') schema.items = convertNode(value, `${path}/items`)
    else if (keyword === 'anyOf' && Array.isArray(value)) {
      schema.anyOf = value.map((option, i) => convertNode(option, `${path}/anyOf/${i}`))
    } else if (keyword === 'properties' && isRecord(value)) {
      schema.properties = Object.fromEntries(
        Object.entries(value).map(([name, child]) => [
          name,
          convertNode(child, `${path}/properties/${name}`),
        ])
      )
    } else {
      const count = COUNTS.find((name) => name === keyword)
      if (!count) throw new UnportableSchemaError(keyword, path)
      schema[count] = convertCount(value, keyword, path)
    }
  }
  if (schema.type === 'object') {
    const keys = Object.keys(schema.properties ?? {})
    const required = schema.required ?? []
    if (schema.additionalProperties !== false) {
      throw new UnportableSchemaError('additionalProperties', path)
    }
    if (keys.length !== required.length || keys.some((key) => !required.includes(key))) {
      throw new UnportableSchemaError('required', path)
    }
  }
  return schema
}

export function portableSchema(input: unknown): JsonSchema {
  return convertNode(input, '')
}
