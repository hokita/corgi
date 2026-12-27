import type { JsonSchema } from '../../shared/jsonSchema'

function enumValues(schema: JsonSchema): unknown[] {
  if (Array.isArray(schema.enum)) return schema.enum
  const branches = (schema.anyOf as JsonSchema[] | undefined) ?? []
  return branches.flatMap((branch) => (Array.isArray(branch.enum) ? branch.enum : []))
}

function withChoices(schema: JsonSchema): JsonSchema {
  const values = enumValues(schema)
  if (values.length === 0) return schema
  const choices = `Must be one of: ${values.map((value) => `'${String(value)}'`).join(', ')}`
  const description = typeof schema.description === 'string' ? `${schema.description} ` : ''
  return { ...schema, description: `${description}${choices}` }
}

function nestedChoices(schema: JsonSchema, depth: number): JsonSchema {
  const out: JsonSchema = {}
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'properties' && typeof value === 'object' && value !== null) {
      out.properties = Object.fromEntries(
        Object.entries(value as Record<string, JsonSchema>).map(([name, property]) => {
          const inner = nestedChoices(property, depth + 1)
          return [name, depth > 0 ? withChoices(inner) : inner]
        })
      )
    } else if (key === 'items' && typeof value === 'object' && value !== null) {
      out.items = nestedChoices(value as JsonSchema, depth)
    } else {
      out[key] = value
    }
  }
  return out
}

export function withNestedChoices(component: JsonSchema): JsonSchema {
  return nestedChoices(component, 0)
}
