import { describe, expect, it } from 'vitest'
import catalog from '../a2ui-agent-catalog.json'
import { a2uiAgentFormat } from '../a2uiAgent'
import { A2UI_FUNCTIONS, a2uiText } from './dynamicValues'
import type { A2uiScope } from './dynamicValues'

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
    expect(a2uiText(value, { model: MODEL, base: '', ...scope })).toBe(expected)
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
    expect(a2uiText(value, { model: MODEL, base: '/shops/1', index: 1 })).toBe(expected)
  })
})
