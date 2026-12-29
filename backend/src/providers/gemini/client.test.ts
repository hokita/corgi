import { describe, expect, it, vi } from 'vitest'

vi.mock('@google/genai', () => ({
  GoogleGenAI: vi.fn().mockImplementation(function () {
    return {}
  }),
}))

import { GoogleGenAI } from '@google/genai'
import { createGeminiClient } from './client'

describe('createGeminiClient', () => {
  it('pins the v1beta API, because the SDK default v1 rejects JSON mode and system instructions', () => {
    createGeminiClient('k')
    expect(GoogleGenAI).toHaveBeenLastCalledWith({ apiKey: 'k', apiVersion: 'v1beta' })
  })
})
