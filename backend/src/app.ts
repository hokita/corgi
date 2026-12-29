import express from 'express'
import cors from 'cors'
import { authMiddleware } from './middleware/auth'
import { clientBuildLogger } from './middleware/clientBuild'
import { GeminiAdapter } from './providers/gemini/GeminiAdapter'
import { AgentLoop } from './core/AgentLoop'
import { DEFAULT_TURN_DEADLINE_MS } from './core/limits'
import type { AgentLoopOptions } from './core/AgentLoop'
import { ModelTitleGenerator } from './core/ModelTitleGenerator'
import type { AIProvider, TitleGenerator, UiComponent } from './providers/AIProvider'
import { createConversationsRouter } from './routes/conversations'
import { enabledOutputModes } from './ui/outputMode'
import { openUIFormat } from './ui/formats/openui'
import { a2uiFormat } from './ui/formats/a2ui'
import { a2uiAgentFormat } from './ui/formats/a2uiAgent'
import { openUILibraryFormat } from './ui/formats/openuiLibrary'

interface CreateAppOptions {
  ai?: AIProvider
  titleGen?: TitleGenerator
}

function positiveInteger(value: string | undefined): number | undefined {
  if (!value || !/^[1-9]\d*$/.test(value)) return undefined
  return Number(value)
}

const UI_COMPONENTS: readonly UiComponent[] = [
  'table',
  'chart',
  'diagram',
  'sequence',
  'flashcards',
]

function uiComponents(value: string | undefined): UiComponent[] {
  const requested = (value ?? '').split(',').map((name) => name.trim())
  return UI_COMPONENTS.filter((component) => requested.includes(component))
}

function outputFormats(value: string | undefined): Pick<AgentLoopOptions, 'formats'> {
  const enabled = enabledOutputModes(value)
  const openui = process.env.GENUI_OPENUI_LIBRARY === 'chat' ? openUILibraryFormat : openUIFormat
  const a2ui = process.env.GENUI_A2UI_CATALOG === 'basic' ? a2uiAgentFormat : a2uiFormat
  const formats = [openui, a2ui].filter((format) => enabled.includes(format.mode))
  if (formats.length === 0) return {}
  return { formats: Object.fromEntries(formats.map((format) => [format.mode, format])) }
}

export function agentLoopOptions(webSearch: boolean): AgentLoopOptions {
  const maxSteps = positiveInteger(process.env.AGENT_MAX_STEPS)
  const components = uiComponents(process.env.GENUI_UI_COMPONENTS)
  const base: AgentLoopOptions = {
    webSearch,
    ...(process.env.GENUI_REASONING === 'true' && { reasoning: true }),
  }
  if (maxSteps === undefined) return base
  return {
    ...base,
    maxSteps,
    turnDeadlineMs: positiveInteger(process.env.AGENT_TURN_DEADLINE_MS) ?? DEFAULT_TURN_DEADLINE_MS,
    ...(components.length > 0 && { uiComponents: components }),
    ...outputFormats(process.env.GENUI_OUTPUT_MODES),
  }
}

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express()
  app.use(cors({ origin: process.env.FRONTEND_URL }))
  app.use(express.json())
  app.get('/health', (_req, res) => res.json({ ok: true }))
  app.use('/api', clientBuildLogger)
  let adapter: GeminiAdapter | undefined
  const model = () => (adapter ??= new GeminiAdapter(requireEnv('GEMINI_API_KEY')))
  const ai = options.ai ?? new AgentLoop(model(), agentLoopOptions(true))
  const titleGen = options.titleGen ?? new ModelTitleGenerator(model())
  app.use(
    '/api/conversations',
    authMiddleware,
    createConversationsRouter(ai, titleGen, {
      protocolV2: process.env.GENUI_PROTOCOL_V2 === 'true',
      activity: process.env.GENUI_ACTIVITY === 'true',
      reasoning: process.env.GENUI_REASONING === 'true',
      sources: process.env.GENUI_SOURCES === 'true',
      ui: uiComponents(process.env.GENUI_UI_COMPONENTS).length > 0,
      outputModes: enabledOutputModes(process.env.GENUI_OUTPUT_MODES),
    })
  )
  return app
}
