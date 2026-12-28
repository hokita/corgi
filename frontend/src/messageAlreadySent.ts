export class MessageAlreadySentError extends Error {
  readonly conversationId: string

  constructor(conversationId: string) {
    super('Message already sent')
    this.name = 'MessageAlreadySentError'
    this.conversationId = conversationId
  }
}

export async function alreadySentConversation(res: Response): Promise<string | undefined> {
  const body: unknown = await res.json().catch(() => undefined)
  return typeof body === 'object' &&
    body !== null &&
    'conversationId' in body &&
    typeof body.conversationId === 'string'
    ? body.conversationId
    : undefined
}
