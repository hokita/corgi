import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Router } from 'express'

const { mockGeminiAdapter, mockAgentLoop, mockModelTitleGenerator, mockCreateConversationsRouter } =
  vi.hoisted(() => ({
    mockGeminiAdapter: vi.fn(),
    mockAgentLoop: vi.fn(),
    mockModelTitleGenerator: vi.fn(),
    mockCreateConversationsRouter: vi.fn(() => Router()),
  }))

vi.mock('./providers/gemini/GeminiAdapter', () => ({
  GeminiAdapter: mockGeminiAdapter,
}))
vi.mock('./core/AgentLoop', () => ({
  AgentLoop: mockAgentLoop,
}))
vi.mock('./core/ModelTitleGenerator', () => ({
  ModelTitleGenerator: mockModelTitleGenerator,
}))
vi.mock('./routes/conversations', () => ({
  createConversationsRouter: mockCreateConversationsRouter,
}))
vi.mock('./middleware/auth', () => ({
  authMiddleware: (_req: unknown, _res: unknown, next: () => void) => next(),
}))

import { createApp } from './app'

describe('createApp', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.GEMINI_API_KEY = 'fake-key'
  })

  it('defaults to an AgentLoop and title generator over one Gemini adapter', () => {
    createApp()
    expect(mockGeminiAdapter).toHaveBeenCalledOnce()
    expect(mockGeminiAdapter).toHaveBeenCalledWith('fake-key')
    const adapter = mockGeminiAdapter.mock.instances[0]
    expect(mockAgentLoop).toHaveBeenCalledWith(adapter, { webSearch: true })
    expect(mockModelTitleGenerator).toHaveBeenCalledWith(adapter)
    expect(mockCreateConversationsRouter).toHaveBeenCalledOnce()
  })

  it('uses provided overrides instead of constructing Gemini providers', () => {
    const stubAI = { chatStream: vi.fn() }
    const stubTitleGen = { generateTitle: vi.fn() }
    createApp({ ai: stubAI as never, titleGen: stubTitleGen as never })
    expect(mockGeminiAdapter).not.toHaveBeenCalled()
    expect(mockAgentLoop).not.toHaveBeenCalled()
    expect(mockModelTitleGenerator).not.toHaveBeenCalled()
    expect(mockCreateConversationsRouter).toHaveBeenCalledWith(stubAI, stubTitleGen)
  })
})
