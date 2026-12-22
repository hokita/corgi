export type NoticeKind = 'truncated' | 'repetition' | 'step_limit' | 'deadline' | 'ui_fallback'

export const NOTICE_TEXT = {
  truncated: '⚠️ Response truncated — output token limit reached.',
  repetition: '⚠️ Response stopped — the model was repeating itself.',
} as const

export function stepLimitNotice(steps: number): string {
  return `⚠️ Stopped after ${steps} tool steps.`
}

export function deadlineNotice(deadlineMs: number): string {
  return `⚠️ Stopped after ${Math.ceil(deadlineMs / 1000)} s.`
}

export function inlineNotice(text: string): string {
  return `\n\n*${text}*`
}
