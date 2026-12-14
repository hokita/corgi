import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Router } from 'express'

const { mockGeminiAdapter, mockAgentLoop, mockModelTitleGenerator, mockCreateConversationsRouter } =
  vi.hoisted(() => ({
    mockGeminiAdapter: vi.fn(),
    mockAgentLoop: vi.fn(),
    mockModelTitleGenerator: vi.fn(),
    mockCreateConversationsRouter: vi.fn<(...args: unknown[]) => Router>(() => Router()),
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

  it('keeps protocol v2 off unless GENUI_PROTOCOL_V2 is "true"', () => {
    delete process.env.GENUI_PROTOCOL_V2
    createApp()
    expect(mockCreateConversationsRouter.mock.calls[0][2]).toEqual({
      protocolV2: false,
      activity: false,
    })

    process.env.GENUI_PROTOCOL_V2 = '1'
    createApp()
    expect(mockCreateConversationsRouter.mock.calls[1][2]).toEqual({
      protocolV2: false,
      activity: false,
    })

    process.env.GENUI_PROTOCOL_V2 = 'true'
    createApp()
    expect(mockCreateConversationsRouter.mock.calls[2][2]).toEqual({
      protocolV2: true,
      activity: false,
    })
    delete process.env.GENUI_PROTOCOL_V2
  })

  it('keeps activity parts off unless GENUI_ACTIVITY is "true"', () => {
    delete process.env.GENUI_ACTIVITY
    createApp()
    expect(mockCreateConversationsRouter.mock.calls[0][2]).toMatchObject({ activity: false })
    process.env.GENUI_ACTIVITY = 'true'
    createApp()
    expect(mockCreateConversationsRouter.mock.calls[1][2]).toMatchObject({ activity: true })
    delete process.env.GENUI_ACTIVITY
  })

  it('uses provided overrides instead of constructing Gemini providers', () => {
    const stubAI = { chatStream: vi.fn() }
    const stubTitleGen = { generateTitle: vi.fn() }
    createApp({ ai: stubAI as never, titleGen: stubTitleGen as never })
    expect(mockGeminiAdapter).not.toHaveBeenCalled()
    expect(mockAgentLoop).not.toHaveBeenCalled()
    expect(mockModelTitleGenerator).not.toHaveBeenCalled()
    expect(mockCreateConversationsRouter).toHaveBeenCalledWith(stubAI, stubTitleGen, {
      protocolV2: false,
      activity: false,
    })
  })
})
