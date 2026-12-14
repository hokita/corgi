import type { Citation } from './model'

export const MAX_SOURCES = 20

function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'https:' || protocol === 'http:'
  } catch {
    return false
  }
}

export function cleanSources(sources: Citation[]): Citation[] {
  const seen = new Set<string>()
  return sources
    .filter((s) => isWebUrl(s.url))
    .filter((s) => {
      if (seen.has(s.url)) return false
      seen.add(s.url)
      return true
    })
    .slice(0, MAX_SOURCES)
}
