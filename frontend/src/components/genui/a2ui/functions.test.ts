import { describe, expect, it } from 'vitest'
import {
  BASIC_FUNCTIONS,
  Catalog,
  DataContext,
  MessageProcessor,
  TextApi,
} from '@a2ui/web_core/v1_0'
import { createA2uiSurface } from './surface'

const CATALOG_ID = 'https://corgi-8732c.web.app/a2ui/catalog/v2.json'

function messages(catalogId: string) {
  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'answer',
        catalogId,
        components: [{ id: 'root', component: 'Text', text: 'x' }],
        dataModel: { items: [{ name: 'Rent', cost: 100, count: 1, open: true }] },
      },
    },
  ]
}

const call = (name: string, args: Record<string, unknown>) => ({ '@call': name, args })

const CASES: [string, unknown, unknown][] = [
  ['formatNumber', call('formatNumber', { value: 1234.5, decimals: 1 }), '1,234.5'],
  [
    'formatCurrency',
    call('formatCurrency', { value: { '@path': 'cost' }, currency: 'JPY' }),
    '¥100.00',
  ],
  [
    'formatDate',
    call('formatDate', { value: '2026-12-24T10:00:00Z', format: 'yyyy-MM-dd' }),
    '2026-12-24',
  ],
  [
    'pluralize',
    call('pluralize', { value: { '@path': 'count' }, one: 'item', other: 'items' }),
    'item',
  ],
  ['and', call('and', { values: [true, { '@path': 'open' }] }), true],
  ['or', call('or', { values: [false, false] }), false],
  ['not', call('not', { value: false }), true],
  [
    'formatString',
    call('formatString', {
      value: '${name} costs ${formatCurrency(value:${cost},currency:"JPY")} (#${@index()})',
    }),
    'Rent costs ¥100.00 (#0)',
  ],
]

describe('A2UI functions on the client', () => {
  const surface = createA2uiSurface(messages(CATALOG_ID))
  if (!surface) throw new Error('no surface')
  const context = new DataContext(surface, '/items/0', 0)

  it.each(CASES)('%s evaluates like the backend summary', (_name, value, expected) => {
    expect(context.resolveDynamicValue(value)).toEqual(expected)
  })

  it('web_core BASIC_FUNCTIONS still fail under zod 4 (revert a2ui/functions.ts when this fails)', () => {
    const processor = new MessageProcessor([
      new Catalog('stock', '1.0', [TextApi], BASIC_FUNCTIONS),
    ])
    processor.processMessages(messages('stock'))
    const stock = processor.getSurface('answer')
    if (!stock) throw new Error('no surface')
    stock.onError.subscribe(() => {})
    expect(new DataContext(stock, '/').resolveDynamicValue(CASES[0][1])).toBeUndefined()
  })
})
