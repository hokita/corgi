import type { ElementNode, ParseResult } from '@openuidev/lang-core'
import {
  validateDiagram,
  validateFlashcards,
  validateSequence,
  MAX_REPORTED_ERRORS,
  MAX_UI_PROPS_BYTES,
} from '../shared/catalog'
import type { Validation } from '../shared/catalog'
import { safeHttpsUrl } from '../shared/links'
import libraryPrompt from './openui-library.prompt.json'
import { preScanOpenUI } from './openui'
import { corgiComponentOf, corgiComponentSchema } from './openuiLibraryDefinition'
import {
  OPENUI_LIBRARY_ROOT,
  isAst,
  isElement,
  openUISummaryOf,
  parseOpenUI,
} from './openuiProgram'
import type { AstNode } from './openuiProgram'
import type { CorgiOpenUIComponent } from './openuiLibraryDefinition'
import { fillNulls } from '../shared/jsonSchema'
import { NO_TEXT_VERSION } from './types'
import type { Decoded, DecodeErrorCode, DecodeIssue, OutputFormat } from './types'

export const MAX_OPENUI_LIBRARY_STATEMENTS = 120

export const LIBRARY_OVERLAY_RULES: readonly string[] = [
  'Answer in chat text. Add ONE openui-lang block only when structure helps (a list with links, a table to compare, with a chart only when it shows something the table does not (a trend over time, shares of a whole), a form to collect answers, steps, several sections); otherwise answer in text with no block.',
  'Write a short sentence before the block and at most one short sentence after it.',
  "Link only to URLs that came from this turn's web search or tool results, and only https URLs. Never invent a URL.",
]

export const LIBRARY_EXAMPLES: readonly string[] = [
  [
    'root = Card([header, list], sources)',
    'header = CardHeader("Ramen near Kyoto Station", "From this search")',
    'list = ListBlock([shop1, shop2])',
    'shop1 = ListItem("Menbaka Ichidai", "Fire ramen, 10 min walk", "Open map", @OpenUrl("https://maps.example.com/menbaka"))',
    'shop2 = ListItem("Honke Daiichi-Asahi", "Soy broth, open late")',
    'sources = [{title: "Best ramen in Kyoto", sourceName: "example.com", url: "https://example.com/kyoto-ramen"}]',
  ].join('\n'),
  [
    'root = Card([header, form])',
    'header = CardHeader("A few questions first")',
    'form = Form("trip", buttons, [budget, pace])',
    'budget = FormControl("Budget", RadioGroup("budget", [RadioItem("Low", "low"), RadioItem("Moderate", "moderate")]))',
    'pace = FormControl("Pace", RadioGroup("pace", [RadioItem("Relaxed", "relaxed"), RadioItem("Packed", "packed")]))',
    'buttons = Buttons([Button("Plan my trip", @ToAssistant("Plan my trip"), "primary")])',
  ].join('\n'),
]

const ALLOWED_STEPS = new Set(['Action', 'ToAssistant', 'OpenUrl'])
const VALIDATORS: Record<CorgiOpenUIComponent, (value: unknown) => Validation<unknown>> = {
  Diagram: validateDiagram,
  Sequence: validateSequence,
  Flashcards: validateFlashcards,
}

class Rejection {
  constructor(
    readonly code: DecodeErrorCode,
    readonly errors: string[],
    readonly issues: DecodeIssue[] = []
  ) {}
}

function failure(code: DecodeErrorCode, errors: string[], issues: DecodeIssue[] = []): Decoded {
  return {
    ok: false,
    code,
    errors: errors.slice(0, MAX_REPORTED_ERRORS),
    issues: issues.slice(0, MAX_REPORTED_ERRORS),
  }
}

function checkStep(node: AstNode): void {
  if (node.k === 'StateRef') {
    throw new Rejection('binding_unsupported', ['State ($variables) is not supported.'])
  }
  if (node.k !== 'Comp') return
  if (!ALLOWED_STEPS.has(node.name ?? '')) {
    throw new Rejection('binding_unsupported', [`@${node.name} is not supported.`])
  }
  if (node.name === 'OpenUrl') {
    const target = node.args?.[0]
    const url = isAst(target) && target.k === 'Str' ? safeHttpsUrl(target.v) : undefined
    if (!url) throw new Rejection('invalid', ['@OpenUrl needs one https URL written as a string.'])
  }
}

function checkCorgiComponent(element: ElementNode, failures: DecodeIssue[]): void {
  const name = element.typeName as CorgiOpenUIComponent
  if (!corgiComponentOf(name)) return
  const checked = VALIDATORS[name](fillNulls(corgiComponentSchema(name), element.props))
  if (!checked.ok) failures.push({ component: name, ...checked.issues[0] })
}

function check(value: unknown, failures: DecodeIssue[], key?: string): void {
  if (Array.isArray(value)) {
    value.forEach((item) => check(item, failures))
    return
  }
  if (typeof value !== 'object' || value === null) {
    if (key === 'url' && typeof value === 'string' && !safeHttpsUrl(value)) {
      throw new Rejection('invalid', ['Links must be https URLs.'])
    }
    return
  }
  if (isElement(value)) {
    checkCorgiComponent(value, failures)
    check(value.props, failures)
    return
  }
  if (isAst(value)) {
    if (key === 'url') throw new Rejection('invalid', ['Links must be https URLs.'])
    checkStep(value)
    for (const [childKey, child] of Object.entries(value)) {
      if (childKey !== 'mappedProps') check(child, failures)
    }
    return
  }
  for (const [childKey, child] of Object.entries(value)) check(child, failures, childKey)
}

function decodeResult(result: ParseResult): Decoded {
  const errors = result.meta.errors.filter((error) => error.severity !== 'warning')
  if (errors.some((error) => error.code === 'unknown-component')) {
    return failure(
      'unknown_component',
      errors.map((error) => error.message),
      errors.map((error) => ({ rule: `openui.${error.code}` }))
    )
  }
  const bindings = [
    ...Object.keys(result.stateDeclarations ?? {}).map((name) => `${name} is not supported.`),
    ...(result.queryStatements ?? []).map(() => 'Query is not supported.'),
    ...(result.mutationStatements ?? []).map(() => 'Mutation is not supported.'),
  ]
  if (bindings.length > 0) return failure('binding_unsupported', bindings)
  const problems = [
    ...errors.map((error) => error.message),
    ...result.meta.unresolved.map((name) => `${name} is used but never defined.`),
    ...result.meta.orphaned.map((name) => `${name} is defined but never used.`),
    ...(result.meta.incomplete ? ['The block is incomplete.'] : []),
  ]
  if (problems.length > 0) {
    return failure('syntax', problems, [
      ...errors.map((error) => ({ rule: `openui.${error.code}` })),
      ...result.meta.unresolved.map(() => ({ rule: 'openui.unresolved' })),
      ...result.meta.orphaned.map(() => ({ rule: 'openui.orphaned' })),
      ...(result.meta.incomplete ? [{ rule: 'openui.incomplete' }] : []),
    ])
  }
  if (!result.root || result.root.typeName !== OPENUI_LIBRARY_ROOT) {
    return failure('syntax', [`The block must define root = ${OPENUI_LIBRARY_ROOT}([...]).`])
  }
  const children = result.root.props.children
  if (!Array.isArray(children) || children.length === 0) {
    return failure('empty', ['The Card has no components.'])
  }
  const componentFailures: DecodeIssue[] = []
  try {
    check(result.root, componentFailures)
  } catch (err) {
    if (err instanceof Rejection) return failure(err.code, err.errors, err.issues)
    throw err
  }
  return { ok: true, items: [], ...(componentFailures.length > 0 && { componentFailures }) }
}

function decodeProgram(source: string): Decoded {
  const rejected = preScanOpenUI(source, MAX_OPENUI_LIBRARY_STATEMENTS)
  if (rejected) return rejected
  if (new TextEncoder().encode(JSON.stringify({ source })).length > MAX_UI_PROPS_BYTES) {
    return failure('too_large', [`The program is larger than ${MAX_UI_PROPS_BYTES} bytes.`])
  }
  const result = parseOpenUI(source)
  if (!result) return failure('syntax', ['The block could not be parsed.'])
  const textVersion = () => openUISummaryOf(result)
  const decoded = decodeResult(result)
  if (!decoded.ok) return { ...decoded, textVersion }
  return { ...decoded, items: [{ component: 'openui', args: { source } }], textVersion }
}

function decode(source: string): Decoded {
  const decoded = decodeProgram(source)
  return decoded.textVersion ? decoded : { ...decoded, textVersion: NO_TEXT_VERSION }
}

function prompt(): string {
  return [
    libraryPrompt,
    '',
    '## corgi rules',
    ...LIBRARY_OVERLAY_RULES.map((rule, i) => `${i + 1}. ${rule}`),
    '',
    '## Examples',
    ...LIBRARY_EXAMPLES.flatMap((example) => ['```openui-lang', example, '```', '']),
  ]
    .join('\n')
    .trimEnd()
}

export const openUILibraryFormat: OutputFormat = {
  mode: 'openui',
  fence: 'openui-lang',
  label: 'OpenUI Lang',
  prompt,
  decode,
  textVersions: true,
}
