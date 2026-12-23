import { ExpressionParser } from '@a2ui/web_core/expressions'
import { MAX_OPENUI_SUMMARY_CHARS } from '../openuiProgram'

type Json = Record<string, unknown>

export interface A2uiScope {
  model: Json
  base: string
  index?: number
}

interface Budget {
  visits: number
  chars: number
}

export interface A2uiEvaluation {
  readonly depth: number
  readonly budget: Budget
  readonly expanding: ReadonlySet<string>
}

interface Call {
  readonly raw: Json
  readonly scope: A2uiScope
  readonly evaluation: A2uiEvaluation
}

type Evaluator = (args: Json, call: Call) => unknown

export const A2UI_LOCALE = 'en-US'
export const MAX_A2UI_EVALUATION_DEPTH = 64
export const MAX_A2UI_EVALUATION_VISITS = 20_000
export const MAX_A2UI_EVALUATION_CHARS = 4 * MAX_OPENUI_SUMMARY_CHARS
export const MAX_A2UI_VALUE_VISITS = 2_000
export const MAX_A2UI_VALUE_CHARS = MAX_OPENUI_SUMMARY_CHARS / 2
const MAX_DECIMALS = 100
const CURRENCY_CODE = /^[A-Za-z]{3}$/
const DECIMAL = /^[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/
const DATE_TOKENS = /yyyy|yy|MMMM|MMM|MM|M|EEEE|E|dd|d|HH|H|hh|h|mm|ss|a/g
const ISO_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/
const WRITTEN_FIELDS = /^([+-]?\d{4,6})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::(\d{2})(?::(\d{2}))?)?)?/

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function pointer(path: string): string[] {
  return path
    .split('/')
    .filter(Boolean)
    .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))
}

export function lookup(model: unknown, parts: string[]): unknown {
  let current = model
  for (const part of parts) {
    if (Array.isArray(current)) current = current[Number(part)]
    else if (isObject(current)) current = current[part]
    else return undefined
  }
  return current
}

export function absolutePath(scope: A2uiScope, path: string): string {
  return path.startsWith('/') ? path : `${scope.base}/${path}`
}

function numeric(value: unknown): number {
  if (typeof value === 'number') return value
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'string' && DECIMAL.test(value.trim())) return Number(value.trim())
  return Number.NaN
}

function truthy(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') return value.toLowerCase() === 'true'
  if (typeof value === 'number') return value !== 0 && !Number.isNaN(value)
  return false
}

function optionalNumber(value: unknown): number | undefined {
  const n = numeric(value)
  return Number.isFinite(n) ? n : undefined
}

function optionalBoolean(value: unknown): boolean | undefined {
  return value === undefined ? undefined : truthy(value)
}

function decimalsOption(value: unknown, fallback: number | undefined): number | undefined | null {
  if (value === undefined) return fallback
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_DECIMALS
    ? value
    : null
}

function digits(decimals: number | undefined) {
  return { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
}

function formatNumber(args: Json): string | undefined {
  const n = numeric(args.value)
  const decimals = decimalsOption(args.decimals, undefined)
  if (!Number.isFinite(n) || decimals === null) return undefined
  return new Intl.NumberFormat(A2UI_LOCALE, {
    ...digits(decimals),
    useGrouping: optionalBoolean(args.grouping),
  }).format(n)
}

function formatCurrency(args: Json): string | undefined {
  const n = numeric(args.value)
  const decimals = decimalsOption(args.decimals, 2)
  const currency = args.currency
  if (!Number.isFinite(n) || decimals === null) return undefined
  if (typeof currency !== 'string' || !CURRENCY_CODE.test(currency)) return undefined
  return new Intl.NumberFormat(A2UI_LOCALE, {
    style: 'currency',
    currency: currency.toUpperCase(),
    ...digits(decimals),
    useGrouping: optionalBoolean(args.grouping),
  }).format(n)
}

function parseTimestamp(value: string): Date | undefined {
  const instant = new Date(ISO_OFFSET.test(value) ? value : `${value}Z`)
  if (Number.isNaN(instant.getTime())) return undefined
  const offset = /([+-])(\d{2}):?(\d{2})$/.exec(value)
  const minutes = offset
    ? (offset[1] === '-' ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3]))
    : 0
  const shifted = new Date(instant.getTime() + minutes * 60_000)
  const written = WRITTEN_FIELDS.exec(value)
  if (!written) return undefined
  const field = (group: number) =>
    written[group] === undefined ? undefined : Number(written[group])
  const same =
    field(1) === shifted.getUTCFullYear() &&
    field(2) === shifted.getUTCMonth() + 1 &&
    field(3) === shifted.getUTCDate() &&
    (field(4) ?? shifted.getUTCHours()) === shifted.getUTCHours() &&
    (field(5) ?? shifted.getUTCMinutes()) === shifted.getUTCMinutes() &&
    (field(6) ?? shifted.getUTCSeconds()) === shifted.getUTCSeconds()
  return same ? shifted : undefined
}

function names(options: Intl.DateTimeFormatOptions, dates: Date[]): string[] {
  const format = new Intl.DateTimeFormat(A2UI_LOCALE, { ...options, timeZone: 'UTC' })
  return dates.map((date) => format.format(date))
}

const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2021, i, 15)))
const WEEKDAYS = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2021, 2, 1 + i)))

function formatDate(args: Json): string {
  if (typeof args.value !== 'string' && typeof args.value !== 'number') return ''
  const date = parseTimestamp(String(args.value))
  if (!date) return ''
  const pattern = typeof args.format === 'string' && args.format ? args.format : 'yyyy-MM-dd'
  if (pattern === 'ISO') return date.toISOString()
  const weekday = (date.getUTCDay() + 6) % 7
  const hours = date.getUTCHours()
  const two = (n: number) => String(n).padStart(2, '0')
  const tokens: Record<string, () => string> = {
    yyyy: () => String(date.getUTCFullYear()),
    yy: () => String(date.getUTCFullYear()).slice(-2),
    MMMM: () => names({ month: 'long' }, MONTHS)[date.getUTCMonth()],
    MMM: () => names({ month: 'short' }, MONTHS)[date.getUTCMonth()],
    MM: () => two(date.getUTCMonth() + 1),
    M: () => String(date.getUTCMonth() + 1),
    EEEE: () => names({ weekday: 'long' }, WEEKDAYS)[weekday],
    E: () => names({ weekday: 'short' }, WEEKDAYS)[weekday],
    dd: () => two(date.getUTCDate()),
    d: () => String(date.getUTCDate()),
    HH: () => two(hours),
    H: () => String(hours),
    hh: () => two(hours % 12 || 12),
    h: () => String(hours % 12 || 12),
    mm: () => two(date.getUTCMinutes()),
    ss: () => two(date.getUTCSeconds()),
    a: () => (hours < 12 ? 'AM' : 'PM'),
  }
  return pattern.replace(DATE_TOKENS, (token) => tokens[token]())
}

function pluralize(args: Json): string {
  const n = numeric(args.value)
  const category =
    n === 0 && args.zero !== undefined
      ? 'zero'
      : n === 1 && args.one !== undefined
        ? 'one'
        : n === 2 && args.two !== undefined
          ? 'two'
          : Number.isFinite(n)
            ? new Intl.PluralRules(A2UI_LOCALE).select(n)
            : 'other'
  return text(args[category] ?? args.other)
}

function logical(args: Json, every: boolean): boolean | undefined {
  const values = args.values
  if (!Array.isArray(values) || values.length < 2) return undefined
  return every ? values.every(truthy) : values.some(truthy)
}

function wireForm(part: unknown): unknown {
  if (Array.isArray(part)) return part.map(wireForm)
  if (!isObject(part)) return part
  if (typeof part.path === 'string') return { '@path': part.path }
  if (typeof part.call === 'string') {
    const args = isObject(part.args) ? part.args : {}
    return {
      '@call': part.call,
      args: Object.fromEntries(Object.entries(args).map(([key, arg]) => [key, wireForm(arg)])),
    }
  }
  return undefined
}

function templateParts(template: string): unknown[] | undefined {
  try {
    return new ExpressionParser().parse(template).map(wireForm)
  } catch {
    return undefined
  }
}

export function startA2uiEvaluation(): A2uiEvaluation {
  return {
    depth: 0,
    budget: { visits: MAX_A2UI_EVALUATION_VISITS, chars: MAX_A2UI_EVALUATION_CHARS },
    expanding: new Set(),
  }
}

export function enterA2uiEvaluation(
  evaluation: A2uiEvaluation,
  expandingPath?: string
): A2uiEvaluation | undefined {
  const { budget, depth, expanding } = evaluation
  if (depth >= MAX_A2UI_EVALUATION_DEPTH || budget.visits <= 0 || budget.chars <= 0)
    return undefined
  if (expandingPath !== undefined && expanding.has(expandingPath)) return undefined
  budget.visits -= 1
  return {
    depth: depth + 1,
    budget,
    expanding: expandingPath === undefined ? expanding : new Set([...expanding, expandingPath]),
  }
}

export function withA2uiValueBudget<T>(
  parent: A2uiEvaluation,
  run: (evaluation: A2uiEvaluation) => T
): T {
  const budget = {
    visits: Math.min(parent.budget.visits, MAX_A2UI_VALUE_VISITS),
    chars: Math.min(parent.budget.chars, MAX_A2UI_VALUE_CHARS),
  }
  const granted = { ...budget }
  const result = run({ ...parent, budget })
  parent.budget.visits -= granted.visits - budget.visits
  parent.budget.chars -= granted.chars - budget.chars
  return result
}

export function chargeA2uiText(evaluation: A2uiEvaluation, text: string): string {
  const kept = text.slice(0, Math.max(evaluation.budget.chars, 0))
  evaluation.budget.chars -= kept.length
  return kept
}

function boundPath(value: unknown, scope: A2uiScope): string | undefined {
  return isObject(value) && typeof value['@path'] === 'string'
    ? absolutePath(scope, value['@path'])
    : undefined
}

function isFormatString(part: unknown): boolean {
  return isObject(part) && part['@call'] === 'formatString'
}

function formatString(args: Json, { raw, scope, evaluation }: Call): string | undefined {
  if (typeof args.value !== 'string') return undefined
  const inner = enterA2uiEvaluation(evaluation, boundPath(raw.value, scope))
  const parts = inner ? templateParts(args.value) : undefined
  if (!inner || !parts) return undefined
  let out = ''
  for (const part of parts) {
    if (inner.budget.chars <= 0) break
    const piece = a2uiText(part, scope, inner)
    out += isFormatString(part) ? piece : chargeA2uiText(inner, piece)
  }
  return out
}

export const A2UI_FUNCTIONS: Record<string, Evaluator> = {
  formatString,
  formatNumber,
  formatCurrency,
  formatDate,
  pluralize,
  openUrl: () => undefined,
  and: (args) => logical(args, true),
  or: (args) => logical(args, false),
  not: (args) => !truthy(args.value),
  '@index': (args, { scope }) =>
    scope.index === undefined ? undefined : scope.index + (optionalNumber(args.offset) ?? 0),
}

function evaluate(value: unknown, scope: A2uiScope, evaluation: A2uiEvaluation): unknown {
  const inner = enterA2uiEvaluation(evaluation)
  if (!inner) return undefined
  if (Array.isArray(value)) return value.map((item) => evaluate(item, scope, inner))
  if (!isObject(value)) return value
  if (typeof value['@path'] === 'string') {
    return lookup(scope.model, pointer(absolutePath(scope, value['@path'])))
  }
  if (!('@call' in value)) return value
  const name = value['@call']
  const evaluator = typeof name === 'string' ? A2UI_FUNCTIONS[name] : undefined
  if (!evaluator) return undefined
  const raw = isObject(value.args) ? value.args : {}
  const args = Object.fromEntries(
    Object.entries(raw).map(([key, arg]) => [key, evaluate(arg, scope, inner)])
  )
  return evaluator(args, { raw, scope, evaluation: inner })
}

export function evaluateA2uiValue(
  value: unknown,
  scope: A2uiScope,
  evaluation: A2uiEvaluation
): unknown {
  return evaluate(value, scope, evaluation)
}

function text(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  if (typeof value === 'boolean') return String(value)
  return ''
}

export function a2uiText(value: unknown, scope: A2uiScope, evaluation: A2uiEvaluation): string {
  return text(evaluate(value, scope, evaluation))
}
