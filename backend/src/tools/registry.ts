import { log } from '../log'
import { z } from 'zod'
import type { ToolSpec } from '../core/model'
import type { FunctionExecutor } from '../providers/AIProvider'
import type { EnglishMistakeData, GetMistakesParams } from '../models/api'
import * as db from '../services/firestore'
import { getHNStories } from '../services/hnCache'
import { HN_BRIEFING_PROMPT } from '../prompts/hackernews'
import { getAnthropicNews } from '../services/anthropicNewsCache'
import { ANTHROPIC_NEWS_BRIEFING_PROMPT } from '../prompts/anthropicNews'

export interface ToolContext {
  uid: string
  conversationId: string
  emitProgress: (message: string) => void
}

type ToolResult = Record<string, unknown>

interface ToolDefinition {
  spec: ToolSpec
  execute: (ctx: ToolContext, args: unknown) => Promise<ToolResult>
}

const englishMistakeArgs = z.object({
  originalText: z.string(),
  correctedText: z.string(),
  category: z.string(),
  severity: z.string(),
  patternKey: z.string(),
  type: z.enum(['mistake', 'suggestion']),
}) satisfies z.ZodType<EnglishMistakeData>

const getMistakesArgs = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  category: z.string().optional(),
}) satisfies z.ZodType<GetMistakesParams>

const noArgs = z.object({})

function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) =>
      issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message
    )
    .join('; ')
}

function defineTool<T>(
  spec: ToolSpec,
  args: z.ZodType<T>,
  run: (ctx: ToolContext, args: T) => Promise<ToolResult>
): ToolDefinition {
  return {
    spec,
    execute: async (ctx, raw) => {
      const parsed = args.safeParse(raw)
      if (!parsed.success) return { error: `invalid arguments: ${describeIssues(parsed.error)}` }
      return run(ctx, parsed.data)
    },
  }
}

const toolDefinitions: ToolDefinition[] = [
  defineTool(
    {
      name: 'save_english_mistake',
      description:
        "Save an English learning point when the user's message contains a grammar mistake, unnatural phrasing, wrong preposition, article error, or word choice issue worth reviewing later — OR when the message is grammatically correct but a native speaker would naturally phrase it differently. Only call for genuinely valuable learning points — skip trivial typos or very minor issues.",
      inputSchema: {
        type: 'object',
        properties: {
          originalText: {
            type: 'string',
            description: "The user's original phrasing",
          },
          correctedText: {
            type: 'string',
            description: 'The improved, natural English version',
          },
          category: {
            type: 'string',
            description: 'One of: grammar, word-choice, preposition, article, phrasing',
          },
          severity: {
            type: 'string',
            description: 'One of: low, medium, high',
          },
          patternKey: {
            type: 'string',
            description: 'A reusable snake_case pattern identifier, e.g. by_gerund_for_method',
          },
          type: {
            type: 'string',
            description:
              '"mistake" if the original was grammatically wrong, "suggestion" if it was already correct but could sound more natural',
          },
        },
        required: ['originalText', 'correctedText', 'category', 'severity', 'patternKey', 'type'],
      },
    },
    englishMistakeArgs,
    async (ctx, args) => {
      await db.saveEnglishMistake(ctx.uid, ctx.conversationId, args)
      ctx.emitProgress('Saving learning point...')
      return { result: 'saved' }
    }
  ),
  defineTool(
    {
      name: 'get_english_mistakes',
      description:
        'Fetch the user\'s saved English learning points from the database. Call this when the user asks to review their mistakes, e.g. "show me today\'s mistakes" or "review my grammar errors this week".',
      inputSchema: {
        type: 'object',
        properties: {
          startDate: {
            type: 'string',
            description: 'ISO date string (YYYY-MM-DD) for the start of the date range, inclusive',
          },
          endDate: {
            type: 'string',
            description: 'ISO date string (YYYY-MM-DD) for the end of the date range, inclusive',
          },
          category: {
            type: 'string',
            description:
              'Filter by category: grammar, word-choice, preposition, article, or phrasing',
          },
        },
        required: [],
      },
    },
    getMistakesArgs,
    async (ctx, args) => {
      ctx.emitProgress('Fetching your mistakes...')
      const mistakes = await db.listEnglishMistakes(ctx.uid, args)
      return { mistakes }
    }
  ),
  defineTool(
    {
      name: 'get_hacker_news_briefing',
      description:
        'Fetch the current Hacker News front page and render a "Morning Coffee Briefing". Call when the user asks for HN news, a morning briefing, or a tech news digest.',
      inputSchema: {
        type: 'object',
        properties: {},
        required: [],
      },
    },
    noArgs,
    async (ctx) => {
      ctx.emitProgress('Fetching Hacker News front page...')
      const stories = await getHNStories()
      return { stories, format_instructions: HN_BRIEFING_PROMPT }
    }
  ),
  defineTool(
    {
      name: 'get_anthropic_news_briefing',
      description:
        "Fetch the latest posts from Anthropic's official news page and render a briefing. Call when the user asks for Claude Code updates, Anthropic news, or what's new from Anthropic/Claude.",
      inputSchema: {
        type: 'object',
        properties: {},
        required: [],
      },
    },
    noArgs,
    async (ctx) => {
      ctx.emitProgress('Fetching Anthropic news...')
      const posts = await getAnthropicNews()
      return { posts, format_instructions: ANTHROPIC_NEWS_BRIEFING_PROMPT }
    }
  ),
]

export interface ToolActivityLabels {
  running: string
  done: string
  failed?: string
}

const ACTIVITY_LABELS: Record<string, ToolActivityLabels | null> = {
  save_english_mistake: null,
  render_table: null,
  render_chart: null,
  render_diagram: null,
  render_sequence: null,
  render_flashcards: null,
  ui_block: { running: 'Building UI', done: 'Built UI', failed: "Couldn't build UI" },
  get_english_mistakes: { running: 'Fetching your mistakes', done: 'Fetched your mistakes' },
  get_hacker_news_briefing: {
    running: 'Fetching Hacker News front page',
    done: 'Fetched Hacker News front page',
  },
  get_anthropic_news_briefing: {
    running: 'Fetching Anthropic news',
    done: 'Fetched Anthropic news',
  },
  web_search: { running: 'Searching the web', done: 'Searched the web' },
}

const GENERIC_ACTIVITY: ToolActivityLabels = { running: 'Using a tool', done: 'Used a tool' }

export function toolActivity(name: string): ToolActivityLabels | undefined {
  const labels = ACTIVITY_LABELS[name]
  if (labels === null) return undefined
  return labels ?? GENERIC_ACTIVITY
}

const DATA_TOOLS: readonly string[] = [
  'get_english_mistakes',
  'get_hacker_news_briefing',
  'get_anthropic_news_briefing',
]

export function isDataTool(name: string): boolean {
  return DATA_TOOLS.includes(name)
}

export const chatToolSpecs: ToolSpec[] = toolDefinitions.map((t) => t.spec)

export function createFunctionExecutor(ctx: ToolContext): FunctionExecutor {
  return async (name, args) => {
    const tool = toolDefinitions.find((t) => t.spec.name === name)
    if (!tool) return { error: 'unknown function' }
    try {
      return await tool.execute(ctx, args)
    } catch (err) {
      log.error('tools.failed', { tool: name, error: err })
      return { error: err instanceof Error ? err.message : 'tool execution failed' }
    }
  }
}
