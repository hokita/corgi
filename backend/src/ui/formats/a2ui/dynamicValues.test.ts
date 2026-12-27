import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import catalog from '../../shared/a2ui-agent-catalog.json'
import { a2uiAgentFormat } from '../a2uiAgent'
import { A2UI_FUNCTIONS, a2uiText, startA2uiEvaluation } from './dynamicValues'
import type { A2uiScope } from './dynamicValues'

const textOf = (value: unknown, scope: A2uiScope) => a2uiText(value, scope, startA2uiEvaluation())

type Case = [label: string, value: unknown, expected: string, scope?: Partial<A2uiScope>]

const call = (name: string, args: Record<string, unknown>) => ({ '@call': name, args })
const path = (p: string) => ({ '@path': p })

const MODEL = {
  name: 'Kyoto',
  cost: 152000,
  seats: 0,
  day: '2026-12-24',
  yes: true,
  no: false,
  shops: [{ name: 'Menbaka' }, { name: 'Asahi' }],
}

const CASES: Record<string, Case[]> = {
  formatString: [
    ['a data model path', call('formatString', { value: 'Trip to ${/name}' }), 'Trip to Kyoto'],
    [
      'a nested function call',
      call('formatString', { value: "Cost: ${formatCurrency(value:${/cost}, currency:'JPY')}" }),
      'Cost: ¥152,000.00',
    ],
    [
      'pluralize inside a template',
      call('formatString', {
        value: "${pluralize(value:${/seats}, zero:'No seats', other:'Seats')} left",
      }),
      'No seats left',
    ],
    [
      'a relative path in a template item',
      call('formatString', { value: 'Hi ${name}' }),
      'Hi Asahi',
      { base: '/shops/1', index: 1 },
    ],
    [
      '@index in a template item',
      call('formatString', { value: 'No. ${@index(offset:1)}' }),
      'No. 2',
      { base: '/shops/1', index: 1 },
    ],
    ['an escaped interpolation', call('formatString', { value: 'Literal \\${x}' }), 'Literal ${x}'],
    ['an unknown function', call('formatString', { value: 'Time: ${now()}' }), 'Time: '],
    ['an unclosed interpolation', call('formatString', { value: 'Cost: ${formatCurrency(' }), ''],
  ],
  formatNumber: [
    ['grouping and decimals', call('formatNumber', { value: 1234.5, decimals: 1 }), '1,234.5'],
    ['no grouping', call('formatNumber', { value: path('/cost'), grouping: false }), '152000'],
    ['a value that is not a number', call('formatNumber', { value: 'many' }), ''],
  ],
  formatCurrency: [
    [
      'a bound amount',
      call('formatCurrency', { value: path('/cost'), currency: 'JPY', decimals: 0 }),
      '¥152,000',
    ],
  ],
  formatDate: [
    [
      'a pattern',
      call('formatDate', { value: path('/day'), format: 'MMM d, yyyy' }),
      'Dec 24, 2026',
    ],
    ['not a date', call('formatDate', { value: 'soon', format: 'MMM d' }), ''],
  ],
  pluralize: [
    [
      'explicit zero at 0',
      call('pluralize', {
        value: path('/seats'),
        zero: 'No seats available',
        other: 'Seats available',
      }),
      'No seats available',
    ],
    [
      'explicit one at 1',
      call('pluralize', { value: 1, one: 'One seat', other: 'Seats' }),
      'One seat',
    ],
    [
      'the CLDR category when no explicit form applies',
      call('pluralize', { value: 0, other: 'seats' }),
      'seats',
    ],
    ['other for 5', call('pluralize', { value: 5, one: 'One seat', other: 'Seats' }), 'Seats'],
  ],
  openUrl: [['no text (void)', call('openUrl', { url: 'https://example.com' }), '']],
  and: [
    ['all true', call('and', { values: [true, path('/yes')] }), 'true'],
    ['one false', call('and', { values: [true, path('/no')] }), 'false'],
  ],
  or: [['one true', call('or', { values: [path('/no'), true] }), 'true']],
  not: [['negates a binding', call('not', { value: path('/yes') }), 'false']],
  '@index': [
    [
      'the template item index plus offset',
      call('@index', { offset: 1 }),
      '2',
      { base: '/shops/1', index: 1 },
    ],
    ['outside a template', call('@index', {}), ''],
  ],
}

function advertisedFunctions(): string[] {
  const components = new Set(Object.keys(catalog.components))
  const names = [...a2uiAgentFormat.prompt([]).matchAll(/^• (@?[A-Za-z]\w*)\(/gm)].map((m) => m[1])
  return [...new Set(names.filter((name) => !components.has(name)))].sort()
}

describe('a2uiText', () => {
  it('has an evaluator and test cases for every function the prompt advertises', () => {
    const advertised = advertisedFunctions()
    expect(advertised).toEqual(expect.arrayContaining(Object.keys(catalog.functions)))
    expect(advertised).toContain('@index')
    expect(Object.keys(A2UI_FUNCTIONS).sort()).toEqual(advertised)
    expect(Object.keys(CASES).sort()).toEqual(advertised)
  })

  const rows = Object.entries(CASES).flatMap(([name, cases]) =>
    cases.map(
      ([label, value, expected, scope]) => [`${name}: ${label}`, value, expected, scope] as const
    )
  )
  it.each(rows)('%s', (_, value, expected, scope) => {
    expect(textOf(value, { model: MODEL, base: '', ...scope })).toBe(expected)
  })

  it.each([
    ['a literal string', 'plain', 'plain'],
    ['a number', 3, '3'],
    ['an absolute path', path('/name'), 'Kyoto'],
    ['a relative path in a template item', path('name'), 'Asahi'],
    ['a missing path', path('/nowhere'), ''],
    ['a path to an object', path('/shops'), ''],
    ['an unknown function', call('now', {}), ''],
    ['a call without a name', { '@call': 7, args: {} }, ''],
    ['null', null, ''],
  ])('%s', (_, value, expected) => {
    expect(textOf(value, { model: MODEL, base: '/shops/1', index: 1 })).toBe(expected)
  })
})

const nestedArray = (levels: number): unknown => {
  let value: unknown = true
  for (let i = 0; i < levels; i++) value = [value]
  return value
}

const HOSTILE_NUMBERS: unknown[] = [
  -1,
  101,
  1.5,
  1e308,
  -1e308,
  Number.NaN,
  'NaN',
  'Infinity',
  '12abc',
  {},
  [],
  null,
  true,
]

const HOSTILE: Record<string, Record<string, unknown>[]> = {
  formatString: [
    { value: 12 },
    { value: null },
    { value: '${formatNumber(value:12, decimals:-1)}' },
    { value: '${'.repeat(5000) },
    { value: '${/a}'.repeat(3000) },
  ],
  formatNumber: [
    ...HOSTILE_NUMBERS.map((decimals) => ({ value: 12, decimals })),
    ...HOSTILE_NUMBERS.map((value) => ({ value })),
    { value: 12, grouping: 'sometimes' },
  ],
  formatCurrency: [
    ...HOSTILE_NUMBERS.map((decimals) => ({ value: 12, currency: 'JPY', decimals })),
    ...['yen!', 'JPYX', 'J', '', 42, null, { code: 'JPY' }].map((currency) => ({
      value: 12,
      currency,
    })),
  ],
  formatDate: [
    ...[
      'garbage',
      '2026-13-45',
      '+999999-01-01',
      '-271821-04-19',
      1e20,
      -1e20,
      Number.NaN,
      {},
      [],
      true,
    ].map((value) => ({ value, format: 'MMM d, yyyy' })),
    { value: '2026-12-24', format: 42 },
    { value: '2026-12-24', format: 'ISO' },
  ],
  pluralize: [
    ...HOSTILE_NUMBERS.map((value) => ({ value, other: 'items' })),
    { value: 3, other: { text: 'items' } },
    { value: 3 },
  ],
  openUrl: [{ url: 42 }, { url: 'javascript:alert(1)' }, {}],
  and: [{ values: 'yes' }, { values: [true] }, { values: nestedArray(20000) }],
  or: [{ values: null }, { values: [nestedArray(20000), false] }],
  not: [{ value: {} }, {}],
  '@index': HOSTILE_NUMBERS.map((offset) => ({ offset })),
}

describe('a2uiText with hostile arguments', () => {
  it('has hostile cases for every advertised function', () => {
    expect(Object.keys(HOSTILE).sort()).toEqual(advertisedFunctions())
  })

  const rows = Object.entries(HOSTILE).flatMap(([name, list]) =>
    list.map((args, i) => [`${name} #${i}`, name, args] as const)
  )
  it.each(rows)('%s never throws and leaves the rest of the text', (_, name, args) => {
    const scope = { model: MODEL, base: '/shops/1', index: 1 }
    const before = textOf(call('formatString', { value: 'before ${/name}' }), scope)
    expect(() => textOf(call(name, args), scope)).not.toThrow()
    expect(typeof textOf(call(name, args), scope)).toBe('string')
    expect(textOf(call('formatString', { value: 'before ${/name}' }), scope)).toBe(before)
  })

  it.each([
    ['formatNumber decimals -1', call('formatNumber', { value: 12, decimals: -1 })],
    ['formatNumber decimals 101', call('formatNumber', { value: 12, decimals: 101 })],
    ['formatNumber decimals 1.5', call('formatNumber', { value: 12, decimals: 1.5 })],
    [
      'formatCurrency decimals -1',
      call('formatCurrency', { value: 12, currency: 'JPY', decimals: -1 }),
    ],
    [
      'formatCurrency with a malformed code',
      call('formatCurrency', { value: 12, currency: 'yen!' }),
    ],
    ['formatDate with an impossible date', call('formatDate', { value: '2026-13-45' })],
  ])('treats %s as unknown: empty text', (_, value) => {
    expect(textOf(value, { model: MODEL, base: '' })).toBe('')
  })

  it('keeps the other parts of a template when one part is invalid', () => {
    const value = call('formatString', {
      value: 'Total ${formatNumber(value:12, decimals:-1)} for ${/name}',
    })
    expect(textOf(value, { model: MODEL, base: '' })).toBe('Total  for Kyoto')
  })
})

describe('startA2uiEvaluation', () => {
  it('is called only by the summary entry point outside tests', () => {
    const root = join(__dirname, '..', '..', '..')
    const callers = readdirSync(root, { recursive: true })
      .map(String)
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .filter((file) => readFileSync(join(root, file), 'utf8').includes('startA2uiEvaluation('))
    expect(callers.sort()).toEqual([
      'ui/formats/a2ui/dynamicValues.ts',
      'ui/formats/a2uiSummary.ts',
    ])
  })
})

describe('formatNumber on a long numeric-looking string', () => {
  it('rejects 64 KiB of digits ending in x in under 50 ms', () => {
    const started = performance.now()
    const text = textOf(call('formatNumber', { value: '1'.repeat(65535) + 'x' }), {
      model: MODEL,
      base: '',
    })
    expect(text).toBe('')
    expect(performance.now() - started).toBeLessThan(50)
  })
})
