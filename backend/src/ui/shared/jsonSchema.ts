export type JsonSchema = Record<string, unknown>

export function nonNull(schema: JsonSchema): { schema: JsonSchema; nullable: boolean } {
  const anyOf = schema.anyOf as JsonSchema[] | undefined
  if (anyOf) {
    const members = anyOf.filter((member) => member.type !== 'null')
    if (members.length === anyOf.length) return { schema, nullable: false }
    const inner =
      members.length === 1
        ? {
            ...members[0],
            ...(schema.description !== undefined && { description: schema.description }),
          }
        : { ...schema, anyOf: members }
    return { schema: inner, nullable: true }
  }
  if (Array.isArray(schema.type) && schema.type.includes('null')) {
    const rest = schema.type.filter((type) => type !== 'null')
    return { schema: { ...schema, type: rest.length === 1 ? rest[0] : rest }, nullable: true }
  }
  return { schema, nullable: false }
}

export function optionalNullables(schema: JsonSchema): JsonSchema {
  const copy: JsonSchema = { ...schema }
  delete copy.$schema
  if (copy.properties) {
    const properties = copy.properties as Record<string, JsonSchema>
    copy.properties = Object.fromEntries(
      Object.entries(properties).map(([name, prop]) => [name, optionalNullables(prop)])
    )
    copy.required = ((copy.required ?? []) as string[]).filter(
      (name) => !nonNull(properties[name]).nullable
    )
  }
  if (copy.items) copy.items = optionalNullables(copy.items as JsonSchema)
  if (Array.isArray(copy.anyOf)) copy.anyOf = (copy.anyOf as JsonSchema[]).map(optionalNullables)
  return copy
}

export function fillNulls(schema: JsonSchema, value: unknown): unknown {
  const { schema: inner } = nonNull(schema)
  if (Array.isArray(value)) {
    return inner.items ? value.map((item) => fillNulls(inner.items as JsonSchema, item)) : value
  }
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(inner.anyOf)) {
    const object = (inner.anyOf as JsonSchema[]).find((member) => member.type === 'object')
    return object ? fillNulls(object, value) : value
  }
  if (inner.type !== 'object') return value
  const properties = (inner.properties ?? {}) as Record<string, JsonSchema>
  const filled: Record<string, unknown> = { ...(value as Record<string, unknown>) }
  for (const [name, prop] of Object.entries(properties)) {
    if (name in filled) filled[name] = fillNulls(prop, filled[name])
    else if (nonNull(prop).nullable) filled[name] = null
  }
  return filled
}
