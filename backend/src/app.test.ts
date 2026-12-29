import { describe, it, expect, vi, afterAll, beforeEach } from 'vitest'
import { Router } from 'express'
import request from 'supertest'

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
import { localServers } from './testing/serveLocally'
import { openUIFormat } from './ui/formats/openui'
import { a2uiFormat } from './ui/formats/a2ui'
import { a2uiAgentFormat } from './ui/formats/a2uiAgent'
import { openUILibraryFormat } from './ui/formats/openuiLibrary'

const { serve, closeAll } = localServers()

afterAll(closeAll)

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

  it('refuses to start without GEMINI_API_KEY', () => {
    delete process.env.GEMINI_API_KEY
    expect(() => createApp()).toThrow('GEMINI_API_KEY is required')
    expect(mockGeminiAdapter).not.toHaveBeenCalled()
  })

  it('refuses to start with an empty GEMINI_API_KEY', () => {
    process.env.GEMINI_API_KEY = ''
    expect(() => createApp()).toThrow('GEMINI_API_KEY is required')
  })

  it('keeps protocol v2 off unless GENUI_PROTOCOL_V2 is "true"', () => {
    delete process.env.GENUI_PROTOCOL_V2
    createApp()
    expect(mockCreateConversationsRouter.mock.calls[0][2]).toEqual({
      protocolV2: false,
      activity: false,
      reasoning: false,
      sources: false,
      ui: false,
      outputModes: ['tools'],
    })

    process.env.GENUI_PROTOCOL_V2 = '1'
    createApp()
    expect(mockCreateConversationsRouter.mock.calls[1][2]).toEqual({
      protocolV2: false,
      activity: false,
      reasoning: false,
      sources: false,
      ui: false,
      outputModes: ['tools'],
    })

    process.env.GENUI_PROTOCOL_V2 = 'true'
    createApp()
    expect(mockCreateConversationsRouter.mock.calls[2][2]).toEqual({
      protocolV2: true,
      activity: false,
      reasoning: false,
      sources: false,
      ui: false,
      outputModes: ['tools'],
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

  it('keeps the two-pass loop unless AGENT_MAX_STEPS is a positive integer', () => {
    for (const value of [undefined, '', 'abc', '0', '-2', '2.5']) {
      vi.clearAllMocks()
      if (value === undefined) delete process.env.AGENT_MAX_STEPS
      else process.env.AGENT_MAX_STEPS = value
      createApp()
      expect(mockAgentLoop.mock.calls[0][1]).toEqual({ webSearch: true })
    }
    delete process.env.AGENT_MAX_STEPS
  })

  it('enables the multi-step loop with the 90 s deadline when AGENT_MAX_STEPS is set', () => {
    process.env.AGENT_MAX_STEPS = '5'
    createApp()
    expect(mockAgentLoop.mock.calls[0][1]).toEqual({
      webSearch: true,
      maxSteps: 5,
      turnDeadlineMs: 90_000,
    })
    process.env.AGENT_TURN_DEADLINE_MS = '60000'
    createApp()
    expect(mockAgentLoop.mock.calls[1][1]).toEqual({
      webSearch: true,
      maxSteps: 5,
      turnDeadlineMs: 60_000,
    })
    delete process.env.AGENT_MAX_STEPS
    delete process.env.AGENT_TURN_DEADLINE_MS
  })

  it('turns on reasoning summaries and sources only for "true"', () => {
    process.env.GENUI_REASONING = 'true'
    process.env.GENUI_SOURCES = 'true'
    createApp()
    expect(mockAgentLoop.mock.calls[0][1]).toEqual({ webSearch: true, reasoning: true })
    expect(mockCreateConversationsRouter.mock.calls[0][2]).toMatchObject({
      reasoning: true,
      sources: true,
    })
    process.env.GENUI_REASONING = '1'
    process.env.GENUI_SOURCES = 'yes'
    createApp()
    expect(mockAgentLoop.mock.calls[1][1]).toEqual({ webSearch: true })
    expect(mockCreateConversationsRouter.mock.calls[1][2]).toMatchObject({
      reasoning: false,
      sources: false,
      ui: false,
      outputModes: ['tools'],
    })
    delete process.env.GENUI_REASONING
    delete process.env.GENUI_SOURCES
  })

  it('enables ui components from GENUI_UI_COMPONENTS, keeping only known ones', () => {
    process.env.AGENT_MAX_STEPS = '5'
    process.env.GENUI_UI_COMPONENTS = ' table, pie '
    createApp()
    expect(mockAgentLoop.mock.calls[0][1]).toMatchObject({ maxSteps: 5, uiComponents: ['table'] })
    expect(mockCreateConversationsRouter.mock.calls[0][2]).toMatchObject({ ui: true })
    process.env.GENUI_UI_COMPONENTS = ''
    createApp()
    expect(mockAgentLoop.mock.calls[1][1]).not.toHaveProperty('uiComponents')
    expect(mockCreateConversationsRouter.mock.calls[1][2]).toMatchObject({ ui: false })
    delete process.env.AGENT_MAX_STEPS
    delete process.env.GENUI_UI_COMPONENTS
  })

  it('enables charts with GENUI_UI_COMPONENTS=table,chart', () => {
    process.env.AGENT_MAX_STEPS = '5'
    process.env.GENUI_UI_COMPONENTS = 'table,chart'
    createApp()
    expect(mockAgentLoop.mock.calls[0][1]).toMatchObject({ uiComponents: ['table', 'chart'] })
    process.env.GENUI_UI_COMPONENTS = 'chart'
    createApp()
    expect(mockAgentLoop.mock.calls[1][1]).toMatchObject({ uiComponents: ['chart'] })
    expect(mockCreateConversationsRouter.mock.calls[1][2]).toMatchObject({ ui: true })
    delete process.env.AGENT_MAX_STEPS
    delete process.env.GENUI_UI_COMPONENTS
  })

  it('enables diagrams with GENUI_UI_COMPONENTS=table,chart,diagram', () => {
    process.env.AGENT_MAX_STEPS = '5'
    process.env.GENUI_UI_COMPONENTS = 'table,chart,diagram'
    createApp()
    expect(mockAgentLoop.mock.calls[0][1]).toMatchObject({
      uiComponents: ['table', 'chart', 'diagram'],
    })
    delete process.env.AGENT_MAX_STEPS
    delete process.env.GENUI_UI_COMPONENTS
  })

  it('enables sequence diagrams with GENUI_UI_COMPONENTS=diagram,sequence', () => {
    process.env.AGENT_MAX_STEPS = '5'
    process.env.GENUI_UI_COMPONENTS = 'diagram,sequence'
    createApp()
    expect(mockAgentLoop.mock.calls[0][1]).toMatchObject({ uiComponents: ['diagram', 'sequence'] })
    delete process.env.AGENT_MAX_STEPS
    delete process.env.GENUI_UI_COMPONENTS
  })

  it('enables output modes from GENUI_OUTPUT_MODES, always offering tools', () => {
    delete process.env.GENUI_OUTPUT_MODES
    createApp()
    expect(mockCreateConversationsRouter.mock.calls[0][2]).toMatchObject({
      outputModes: ['tools'],
    })
    process.env.GENUI_OUTPUT_MODES = 'a2ui, bogus'
    createApp()
    expect(mockCreateConversationsRouter.mock.calls[1][2]).toMatchObject({
      outputModes: ['tools', 'a2ui'],
    })
    delete process.env.GENUI_OUTPUT_MODES
  })

  it('registers each output format only when GENUI_OUTPUT_MODES enables it', () => {
    process.env.AGENT_MAX_STEPS = '5'
    process.env.GENUI_UI_COMPONENTS = 'table'
    process.env.GENUI_OUTPUT_MODES = 'openui,a2ui'
    createApp()
    expect(mockAgentLoop.mock.calls[0][1].formats).toEqual({
      openui: openUIFormat,
      a2ui: a2uiFormat,
    })
    process.env.GENUI_OUTPUT_MODES = 'a2ui'
    createApp()
    expect(mockAgentLoop.mock.calls[1][1].formats).toEqual({ a2ui: a2uiFormat })
    process.env.GENUI_OUTPUT_MODES = ''
    createApp()
    expect(mockAgentLoop.mock.calls[2][1]).not.toHaveProperty('formats')
    delete process.env.AGENT_MAX_STEPS
    delete process.env.GENUI_UI_COMPONENTS
    delete process.env.GENUI_OUTPUT_MODES
  })

  it('uses the OpenUI library format only when GENUI_OPENUI_LIBRARY=chat', () => {
    process.env.AGENT_MAX_STEPS = '5'
    process.env.GENUI_UI_COMPONENTS = 'table'
    process.env.GENUI_OUTPUT_MODES = 'openui'
    process.env.GENUI_OPENUI_LIBRARY = 'chat'
    createApp()
    expect(mockAgentLoop.mock.calls[0][1].formats).toEqual({ openui: openUILibraryFormat })
    process.env.GENUI_OPENUI_LIBRARY = 'full'
    createApp()
    expect(mockAgentLoop.mock.calls[1][1].formats).toEqual({ openui: openUIFormat })
    delete process.env.GENUI_OPENUI_LIBRARY
    createApp()
    expect(mockAgentLoop.mock.calls[2][1].formats).toEqual({ openui: openUIFormat })
    delete process.env.AGENT_MAX_STEPS
    delete process.env.GENUI_UI_COMPONENTS
    delete process.env.GENUI_OUTPUT_MODES
  })

  it('uses the A2UI agent SDK format only when GENUI_A2UI_CATALOG=basic', () => {
    process.env.AGENT_MAX_STEPS = '5'
    process.env.GENUI_UI_COMPONENTS = 'table'
    process.env.GENUI_OUTPUT_MODES = 'a2ui'
    process.env.GENUI_A2UI_CATALOG = 'basic'
    createApp()
    expect(mockAgentLoop.mock.calls[0][1].formats).toEqual({ a2ui: a2uiAgentFormat })
    process.env.GENUI_A2UI_CATALOG = 'corgi'
    createApp()
    expect(mockAgentLoop.mock.calls[1][1].formats).toEqual({ a2ui: a2uiFormat })
    delete process.env.GENUI_A2UI_CATALOG
    createApp()
    expect(mockAgentLoop.mock.calls[2][1].formats).toEqual({ a2ui: a2uiFormat })
    delete process.env.AGENT_MAX_STEPS
    delete process.env.GENUI_UI_COMPONENTS
    delete process.env.GENUI_OUTPUT_MODES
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
      reasoning: false,
      sources: false,
      ui: false,
      outputModes: ['tools'],
    })
  })

  it('allows X-Corgi-Build in a CORS preflight', async () => {
    process.env.FRONTEND_URL = 'https://corgi.example'
    const res = await request(await serve(createApp()))
      .options('/api/conversations')
      .set('Origin', 'https://corgi.example')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'x-corgi-build,authorization,content-type')
    expect(res.headers['access-control-allow-headers']).toContain('x-corgi-build')
    delete process.env.FRONTEND_URL
  })

  it('logs the client build of API requests', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await request(await serve(createApp()))
      .get('/api/conversations')
      .set('X-Corgi-Build', 'b1')
    const lines = log.mock.calls.map((call) => JSON.parse(String(call[0])))
    expect(lines).toContainEqual(expect.objectContaining({ clientBuild: 'b1' }))
    log.mockRestore()
  })

  it('does not log health checks', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await request(await serve(createApp())).get('/health')
    expect(log).not.toHaveBeenCalled()
    log.mockRestore()
  })
})
