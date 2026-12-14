export type NoticeKind = 'truncated' | 'repetition'

export const NOTICE_TEXT: Record<NoticeKind, string> = {
  truncated: '⚠️ Response truncated — output token limit reached.',
  repetition: '⚠️ Response stopped — the model was repeating itself.',
}

export function inlineNotice(kind: NoticeKind): string {
  return `\n\n*${NOTICE_TEXT[kind]}*`
}
