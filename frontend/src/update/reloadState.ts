const DRAFT_KEY = 'corgi:draft'
const OPEN_CONVERSATION_KEY = 'corgi:open-conversation'

function read(key: string): string | null {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, value)
  } catch {
    return
  }
}

export function saveDraft(text: string): void {
  write(DRAFT_KEY, text.trim() === '' ? null : text)
}

export function readDraft(): string {
  return read(DRAFT_KEY) ?? ''
}

export function clearDraft(): void {
  write(DRAFT_KEY, null)
}

export function saveOpenConversation(id: string | null): void {
  write(OPEN_CONVERSATION_KEY, id)
}

export function readOpenConversation(): string | null {
  return read(OPEN_CONVERSATION_KEY)
}

export function clearOpenConversation(): void {
  write(OPEN_CONVERSATION_KEY, null)
}
