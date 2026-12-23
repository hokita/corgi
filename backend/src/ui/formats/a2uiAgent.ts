import {
  A2uiError,
  A2uiGenerator,
  CatalogConfig,
  ExpressCompiler,
  ExpressFormatFactory,
  ExpressParseError,
  ExpressSyntaxError,
  ExpressUndefinedChildError,
  ExpressUndefinedRootError,
  ExpressUnknownComponentError,
  ExpressUnknownFunctionError,
  InMemoryCatalogProvider,
  ParseError,
} from '@a2ui/agent'
import type { CatalogApi } from '@a2ui/agent'
import { MAX_BLOCK_BYTES } from '../../core/blockExtractor'
import { MAX_REPORTED_ERRORS } from '../catalog'
import catalogDocument from './a2ui-agent-catalog.json'
import { CORGI_A2UI_AGENT_CATALOG_ID } from './a2uiAgentCatalog'
import { validateA2uiSurface } from './a2uiSurface'
import type { Decoded, DecodeErrorCode, OutputFormat } from './types'

const VERSION = '1.0'
const SURFACE_ID = 'answer'

const CHECKS_RULE_START = '7. Logic and validation:'
const CHECKS_HEADING =
  'Use these exact positional signatures to instantiate check rules or logic functions:'
const FUNCTIONS_HEADING = 'Use these exact positional signatures to call logic functions:'

export const A2UI_AGENT_OVERLAY_RULES: readonly string[] = [
  'Answer in chat text. Add ONE <a2ui> block only when structure helps (a form to collect answers, choices, tabs, a list with links, a table or a chart); otherwise answer in text with no block.',
  'Write a short sentence before the block and at most one short sentence after it. Never put prose inside the block.',
  "Link only to URLs that came from this turn's web search or tool results, and only https URLs. Never invent a URL.",
  'To ask the user for input, bind each input to $/form/..., then add one Button whose Event context carries those values and whose userMessage says what the user is sending.',
]

export const A2UI_AGENT_EXAMPLES: readonly string[] = [
  [
    `surface("${SURFACE_ID}")`,
    '$/form/budget = ["moderate"]',
    '$/form/pace = 3',
    'root = Column([intro, budget, pace, go])',
    'intro = Text("A few questions first.")',
    'budget = ChoicePicker("Budget", _, [{label: "Low", value: "low"}, {label: "Moderate", value: "moderate"}], $/form/budget)',
    'pace = Slider("Sights a day", 1, 6, $/form/pace)',
    'go = Button(Text("Plan my trip"), "primary", Event("plan_trip", {budget: $/form/budget, pace: $/form/pace}, userMessage="Plan my trip"))',
  ].join('\n'),
  [
    `surface("${SURFACE_ID}")`,
    '$/shops = [{name: "Menbaka Ichidai", note: "Fire ramen, 10 min walk", url: "https://maps.example.com/menbaka"}, {name: "Honke Daiichi-Asahi", note: "Soy broth, open late", url: "https://maps.example.com/asahi"}]',
    'root = Card(Column([title, shops]))',
    'title = Text("**Ramen near Kyoto Station**")',
    'shops = List(_template($/shops, shop))',
    'shop = Row([Text(formatString("**${name}**: ${note}")), Button(Text("Map"), "borderless", openUrl($url))])',
  ].join('\n'),
]

function catalogApi(): CatalogApi {
  return new InMemoryCatalogProvider(catalogDocument as Record<string, unknown>).load()
}

let catalog: CatalogApi | undefined
const loadedCatalog = () => (catalog ??= catalogApi())

export function rawExpressSnippet(): string {
  const generator = new A2uiGenerator(
    [new CatalogConfig(loadedCatalog())],
    undefined,
    new ExpressFormatFactory()
  )
  return generator.createProcessor({ supportedCatalogIds: [CORGI_A2UI_AGENT_CATALOG_ID] })
    .promptSnippet
}

function replaceOnce(text: string, target: string, replacement: string): string {
  const at = text.indexOf(target)
  if (at === -1 || text.indexOf(target, at + 1) !== -1) {
    throw new Error(`The A2UI SDK prompt no longer has exactly one "${target}"`)
  }
  return text.slice(0, at) + replacement + text.slice(at + target.length)
}

function withoutChecksRule(snippet: string): string {
  const start = snippet.indexOf(CHECKS_RULE_START)
  const end = snippet.indexOf('\n\n8. ', start)
  if (start === -1 || end === -1) {
    throw new Error('The A2UI SDK prompt no longer has grammar rule 7 before rule 8')
  }
  return snippet.slice(0, start) + snippet.slice(end + 2)
}

let sdkPrompt: string | undefined

export function a2uiAgentSdkPrompt(): string {
  sdkPrompt ??= replaceOnce(
    withoutChecksRule(rawExpressSnippet()),
    CHECKS_HEADING,
    FUNCTIONS_HEADING
  )
  return sdkPrompt
}

function prompt(): string {
  return [
    a2uiAgentSdkPrompt(),
    '',
    '## corgi rules',
    ...A2UI_AGENT_OVERLAY_RULES.map((rule, i) => `${i + 1}. ${rule}`),
    '',
    '## corgi examples',
    ...A2UI_AGENT_EXAMPLES.flatMap((example) => ['<a2ui>', example, '</a2ui>', '']),
  ]
    .join('\n')
    .trimEnd()
}

function failure(code: DecodeErrorCode, errors: string[]): Decoded {
  return { ok: false, code, errors: errors.slice(0, MAX_REPORTED_ERRORS) }
}

function compileFailureCode(err: A2uiError): DecodeErrorCode {
  if (err instanceof ExpressParseError || err instanceof ExpressSyntaxError) return 'syntax'
  if (err instanceof ParseError) return 'syntax'
  if (err instanceof ExpressUnknownComponentError || err instanceof ExpressUnknownFunctionError) {
    return 'unknown_component'
  }
  if (err instanceof ExpressUndefinedRootError || err instanceof ExpressUndefinedChildError) {
    return 'unresolved'
  }
  return 'invalid'
}

function compile(source: string): { messages: unknown[] } | Decoded {
  try {
    const compiler = new ExpressCompiler([loadedCatalog()], VERSION)
    return { messages: compiler.compile(source, SURFACE_ID, true, VERSION) as unknown[] }
  } catch (err) {
    if (err instanceof A2uiError) return failure(compileFailureCode(err), [err.message])
    throw err
  }
}

function decode(source: string): Decoded {
  if (Buffer.byteLength(source) > MAX_BLOCK_BYTES) {
    return failure('too_large', [`The block is larger than ${MAX_BLOCK_BYTES} bytes.`])
  }
  if (!source.trim()) return failure('empty', ['The block is empty.'])
  const compiled = compile(source)
  if (!('messages' in compiled)) return compiled
  const checked = validateA2uiSurface(compiled.messages)
  if (!checked.ok) return failure(checked.code, checked.errors)
  return { ok: true, items: [{ component: 'a2ui', args: { messages: checked.messages } }] }
}

export const a2uiAgentFormat: OutputFormat = {
  mode: 'a2ui',
  fence: { open: '<a2ui>', close: '</a2ui>' },
  label: 'A2UI',
  prompt,
  decode,
}
