import { GoogleGenAI } from '@google/genai'
import { GEMINI_API_VERSION } from './config'

export function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({ apiKey, apiVersion: GEMINI_API_VERSION })
}
