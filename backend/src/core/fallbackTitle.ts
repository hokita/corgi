const FALLBACK_TITLE_LENGTH = 40

export function fallbackTitle(message: string): string {
  return message.slice(0, FALLBACK_TITLE_LENGTH)
}
