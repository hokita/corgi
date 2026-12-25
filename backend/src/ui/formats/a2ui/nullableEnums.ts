type Json = Record<string, unknown>

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function enumHolder(schema: unknown): Json | undefined {
  if (!isObject(schema)) return undefined
  if (Array.isArray(schema.enum)) return schema
  for (const key of ['anyOf', 'oneOf']) {
    const branches = schema[key]
    if (!Array.isArray(branches)) continue
    for (const branch of branches) {
      const holder = enumHolder(branch)
      if (holder) return holder
    }
  }
  return undefined
}

function required(schema: Json, out = new Set<string>()): Set<string> {
  if (Array.isArray(schema.required)) for (const name of schema.required) out.add(String(name))
  if (Array.isArray(schema.allOf))
    for (const sub of schema.allOf) if (isObject(sub)) required(sub, out)
  return out
}

function allowNull(schema: Json, mandatory: Set<string>): void {
  if (isObject(schema.properties)) {
    for (const [name, property] of Object.entries(schema.properties)) {
      const holder = mandatory.has(name) ? undefined : enumHolder(property)
      const values = holder?.enum as unknown[] | undefined
      if (values && !values.includes(null)) values.push(null)
    }
  }
  if (Array.isArray(schema.allOf)) {
    for (const sub of schema.allOf) if (isObject(sub)) allowNull(sub, mandatory)
  }
}

export function withNullableOptionalEnums<T>(catalog: T): T {
  const copy = structuredClone(catalog) as Json
  const components = isObject(copy.components) ? copy.components : {}
  for (const schema of Object.values(components)) {
    if (isObject(schema)) allowNull(schema, required(schema))
  }
  return copy as T
}
