const DRAFT_KEY = 'corgi:draft'

export function saveDraft(text: string): void {
  try {
    if (text.trim() === '') sessionStorage.removeItem(DRAFT_KEY)
    else sessionStorage.setItem(DRAFT_KEY, text)
  } catch {
    return
  }
}

export function takeDraft(): string {
  try {
    const draft = sessionStorage.getItem(DRAFT_KEY) ?? ''
    sessionStorage.removeItem(DRAFT_KEY)
    return draft
  } catch {
    return ''
  }
}

const OPEN_CONVERSATION_KEY = 'corgi:open-conversation'

export function saveOpenConversation(id: string | null): void {
  try {
    if (id === null) sessionStorage.removeItem(OPEN_CONVERSATION_KEY)
    else sessionStorage.setItem(OPEN_CONVERSATION_KEY, id)
  } catch {
    return
  }
}

export function takeOpenConversation(): string | null {
  try {
    const id = sessionStorage.getItem(OPEN_CONVERSATION_KEY)
    sessionStorage.removeItem(OPEN_CONVERSATION_KEY)
    return id
  } catch {
    return null
  }
}
