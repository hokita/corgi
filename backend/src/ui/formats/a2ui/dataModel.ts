import { pointer } from './dynamicValues'

type Json = Record<string, unknown>

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assign(model: Json, path: string | undefined, value: unknown): Json {
  const parts = pointer(path ?? '/')
  if (parts.length === 0) return isObject(value) ? { ...value } : model
  let current: Json = model
  for (const part of parts.slice(0, -1)) {
    if (!isObject(current[part])) current[part] = {}
    current = current[part] as Json
  }
  current[parts[parts.length - 1]] = value
  return model
}

export function a2uiDataModel(messages: unknown[]): Json {
  let model: Json = {}
  for (const message of messages) {
    if (!isObject(message)) continue
    const create = message.createSurface
    const data = message.updateDataModel
    if (isObject(create) && isObject(create.dataModel)) model = structuredClone(create.dataModel)
    if (isObject(data)) {
      model = assign(model, typeof data.path === 'string' ? data.path : undefined, data.value)
    }
  }
  return model
}
