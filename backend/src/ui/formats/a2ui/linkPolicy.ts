import { safeHttpsUrl } from '../../links'

type Json = Record<string, unknown>

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isBinding(value: unknown): value is Json {
  return isObject(value) && '@path' in value
}

function isCall(value: unknown): value is Json {
  return isObject(value) && '@call' in value
}

const MARKDOWN_TARGET = /\]\(\s*<?([^)\s>]+)/g
const AUTOLINK = /<([a-z][a-z0-9+.-]*:[^>\s]*)>/gi
const BARE_URL = /\b[a-z][a-z0-9+.-]*:\/\/[^\s<>()[\]"']*/gi

const FENCED_CODE = /^ {0,3}(~{3,})[^\n]*\n[\s\S]*?^ {0,3}\1~*[ \t]*$/gm
const CODE_SPAN = /(`+)[\s\S]*?(?<!`)\1(?!`)/g

function withoutCode(text: string): string {
  return text.replace(FENCED_CODE, ' ').replace(CODE_SPAN, ' ')
}

function linksIn(raw: string): string[] {
  const text = withoutCode(raw)
  return [
    ...[...text.matchAll(MARKDOWN_TARGET)].map((match) => match[1]),
    ...[...text.matchAll(AUTOLINK)].map((match) => match[1]),
    ...[...text.matchAll(BARE_URL)].map((match) => match[0]),
  ]
}

function strings(value: unknown, out: string[]): string[] {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) value.forEach((item) => strings(item, out))
  else if (isObject(value)) Object.values(value).forEach((item) => strings(item, out))
  return out
}

const SCHEME_START = /^\s*[a-z][a-z0-9+.-]*:\S/i

function dataModels(messages: unknown[]): unknown[] {
  return messages.flatMap((message) => {
    if (!isObject(message)) return []
    const create = message.createSurface
    const update = message.updateDataModel
    return [
      ...(isObject(create) && 'dataModel' in create ? [create.dataModel] : []),
      ...(isObject(update) && 'value' in update ? [update.value] : []),
    ]
  })
}

function openUrlTarget(url: unknown): boolean {
  if (typeof url === 'string') return safeHttpsUrl(url) !== undefined
  if (isBinding(url)) return true
  if (!isCall(url) || url['@call'] !== 'formatString' || !isObject(url.args)) return false
  const template = url.args.value
  return typeof template === 'string' && safeHttpsUrl(template.split('${')[0]) !== undefined
}

function openUrlCalls(value: unknown, out: Json[]): Json[] {
  if (Array.isArray(value)) value.forEach((item) => openUrlCalls(item, out))
  else if (isObject(value)) {
    if (value['@call'] === 'openUrl') out.push(value)
    Object.values(value).forEach((item) => openUrlCalls(item, out))
  }
  return out
}

export function a2uiLinkErrors(messages: unknown[]): string[] {
  const linked = strings(messages, []).flatMap(linksIn)
  const schemed = strings(dataModels(messages), [])
    .filter((text) => SCHEME_START.test(text))
    .map((text) => text.trim())
  const bad = [...new Set([...linked, ...schemed].filter((url) => !safeHttpsUrl(url)))]
  if (bad.length > 0) return bad.map((url) => `Links must be https URLs: ${url}`)
  const unsafe = openUrlCalls(messages, []).some(
    (call) => !openUrlTarget(isObject(call.args) ? call.args.url : undefined)
  )
  return unsafe
    ? ['openUrl needs an https URL, a data binding, or formatString starting with https://.']
    : []
}
