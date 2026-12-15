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
