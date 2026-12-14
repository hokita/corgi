export interface Message {
  role: 'user' | 'assistant'
  content: string
}

export type StreamItem = string | { type: 'suggestions'; items: string[] }

export type FunctionExecutor = (name: string, args: unknown) => Promise<Record<string, unknown>>

export interface AIProvider {
  chatStream(
    history: Message[],
    newMessage: string,
    executeFn: FunctionExecutor,
    signal?: AbortSignal
  ): AsyncIterable<StreamItem>
}

export interface TitleGenerator {
  generateTitle(message: string): Promise<string>
}
