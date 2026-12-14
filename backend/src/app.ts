import express from 'express'
import cors from 'cors'
import { authMiddleware } from './middleware/auth'
import { GeminiAdapter } from './providers/gemini/GeminiAdapter'
import { AgentLoop } from './core/AgentLoop'
import { ModelTitleGenerator } from './core/ModelTitleGenerator'
import type { AIProvider, TitleGenerator } from './providers/AIProvider'
import { createConversationsRouter } from './routes/conversations'

interface CreateAppOptions {
  ai?: AIProvider
  titleGen?: TitleGenerator
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express()
  app.use(cors({ origin: process.env.FRONTEND_URL }))
  app.use(express.json())
  app.get('/health', (_req, res) => res.json({ ok: true }))
  let adapter: GeminiAdapter | undefined
  const model = () => (adapter ??= new GeminiAdapter(process.env.GEMINI_API_KEY!))
  const ai = options.ai ?? new AgentLoop(model(), { webSearch: true })
  const titleGen = options.titleGen ?? new ModelTitleGenerator(model())
  app.use(
    '/api/conversations',
    authMiddleware,
    createConversationsRouter(ai, titleGen, {
      protocolV2: process.env.GENUI_PROTOCOL_V2 === 'true',
      activity: process.env.GENUI_ACTIVITY === 'true',
    })
  )
  return app
}
