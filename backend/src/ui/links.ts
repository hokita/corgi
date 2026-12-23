export function safeHttpsUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.startsWith('https://')) return undefined
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return undefined
  }
  if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) {
    return undefined
  }
  return url.href
}
