export interface GeminiModels {
  chat: string
  title: string
  suggestions: string
}

export const DEFAULT_GEMINI_MODELS: GeminiModels = {
  chat: 'gemini-3.6-flash',
  title: 'gemini-2.5-flash-lite',
  suggestions: 'gemini-2.5-flash-lite',
}

export const GEMINI_API_VERSION = 'v1beta'
