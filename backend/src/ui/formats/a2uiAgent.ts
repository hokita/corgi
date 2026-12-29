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
import catalogDocument from '../shared/a2ui-agent-catalog.json'
import { CORGI_A2UI_AGENT_CATALOG_ID } from './a2uiAgentCatalog'
import { validateA2uiSurface } from './a2uiSurface'
import { a2uiSummary } from './a2uiSummary'
import { withNullableOptionalEnums } from './a2ui/nullableEnums'
import { bindQuotedNames } from './a2ui/quotedBindings'
import { promptWithoutChecks } from './a2ui/withoutChecks'
import { NO_TEXT_VERSION, decodeFailure } from './types'
import type { Decoded, DecodeErrorCode, OutputFormat } from './types'

const VERSION = '1.0'
const SURFACE_ID = 'answer'

export const A2UI_AGENT_OVERLAY_RULES: readonly string[] = [
  'Answer in chat text. Add ONE <a2ui> block only when structure helps (a form to collect answers, choices, tabs, a list with links, a table to compare, with a chart only when it shows something the table does not (a trend over time, shares of a whole), numbered steps for a how-to); otherwise answer in text with no block.',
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
  [
    `surface("${SURFACE_ID}")`,
    'root = Column([specs, trend])',
    'specs = Table("Rent by city", [{label: "City", align: "left", format: "text"}, {label: "1LDK (JPY)", align: "right", format: "currency"}], [{cells: ["Tokyo", 152000]}, {cells: ["Osaka", 98000]}])',
    'trend = Chart("line", "Tokyo 1LDK rent, 2021–2025 (JPY)", {label: "Year", type: "category", values: ["2021", "2022", "2023", "2024", "2025"]}, [{label: "Tokyo", values: [138000, 141000, 144000, 148000, 152000]}], unit="JPY")',
  ].join('\n'),
  [
    `surface("${SURFACE_ID}")`,
    '$/steps = [{n: 1, title: "Create it", detail: "`python3 -m venv .venv`"}, {n: 2, title: "Activate it", detail: "`source .venv/bin/activate`"}, {n: 3, title: "Install", detail: "`pip install requests`"}]',
    'root = Column([title, steps])',
    'title = Text("**Set up a virtual environment**")',
    'steps = List(_template($/steps, step))',
    'step = Card(Text(formatString("**${n}. ${title}**\\n${detail}")))',
  ].join('\n'),
]

function catalogApi(): CatalogApi {
  return new InMemoryCatalogProvider(catalogDocument as Record<string, unknown>).load()
}

let catalog: CatalogApi | undefined
const loadedCatalog = () => (catalog ??= catalogApi())

let compilerCatalog: CatalogApi | undefined
const loadedCompilerCatalog = () =>
  (compilerCatalog ??= new InMemoryCatalogProvider(
    withNullableOptionalEnums(catalogDocument as Record<string, unknown>)
  ).load())

export function rawExpressSnippet(): string {
  const generator = new A2uiGenerator(
    [new CatalogConfig(loadedCatalog())],
    undefined,
    new ExpressFormatFactory()
  )
  return generator.createProcessor({ supportedCatalogIds: [CORGI_A2UI_AGENT_CATALOG_ID] })
    .promptSnippet
}

let sdkPrompt: string | undefined

export function a2uiAgentSdkPrompt(): string {
  sdkPrompt ??= promptWithoutChecks(rawExpressSnippet())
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

function compiler(): ExpressCompiler {
  return new ExpressCompiler([loadedCompilerCatalog()], VERSION)
}

function streamedSoFar(source: string): unknown[] {
  try {
    return compiler().compile(source, SURFACE_ID, false, VERSION)
  } catch (err) {
    if (err instanceof A2uiError) return []
    throw err
  }
}

function compile(source: string): { messages: unknown[] } | Decoded {
  try {
    return { messages: compiler().compile(source, SURFACE_ID, true, VERSION) }
  } catch (err) {
    if (err instanceof A2uiError) {
      return decodeFailure(
        compileFailureCode(err),
        [err.message],
        [{ rule: `a2ui.${err.constructor.name}` }]
      )
    }
    throw err
  }
}

function decodeSurface(source: string): Decoded {
  if (Buffer.byteLength(source) > MAX_BLOCK_BYTES) {
    return decodeFailure('too_large', [`The block is larger than ${MAX_BLOCK_BYTES} bytes.`])
  }
  if (!source.trim()) return decodeFailure('empty', ['The block is empty.'])
  const compiled = compile(source)
  if (!('messages' in compiled)) {
    return { ...compiled, textVersion: () => a2uiSummary(streamedSoFar(source)) }
  }
  const bound = bindQuotedNames(compiled.messages)
  const normalized = bound.ok ? bound.messages : compiled.messages
  const textVersion = () => a2uiSummary(normalized)
  const checked = validateA2uiSurface(compiled.messages)
  if (!checked.ok)
    return { ...decodeFailure(checked.code, checked.errors, checked.issues), textVersion }
  if (!bound.ok) return { ...decodeFailure('invalid', bound.errors), textVersion }
  return {
    ok: true,
    items: [{ component: 'a2ui', args: { messages: bound.messages } }],
    ...(checked.componentFailures && { componentFailures: checked.componentFailures }),
    textVersion,
  }
}

function decode(source: string): Decoded {
  const decoded = decodeSurface(source)
  return decoded.textVersion ? decoded : { ...decoded, textVersion: NO_TEXT_VERSION }
}

export const a2uiAgentFormat: OutputFormat = {
  mode: 'a2ui',
  fence: { open: '<a2ui>', close: '</a2ui>' },
  label: 'A2UI',
  prompt,
  decode,
  textVersions: true,
}
