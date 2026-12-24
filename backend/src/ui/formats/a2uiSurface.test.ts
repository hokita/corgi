import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CORGI_A2UI_AGENT_CATALOG_ID } from './a2uiAgentCatalog'
import {
  MAX_A2UI_SURFACE_COMPONENTS,
  MAX_A2UI_SURFACE_EXPANDED,
  validateA2uiSurface,
} from './a2uiSurface'
import type { DecodeErrorCode } from './types'

type Component = Record<string, unknown>

const TABLE: Component = {
  id: 't',
  component: 'Table',
  title: 'Rent',
  columns: [{ label: 'City' }, { label: 'Rent (JPY)', format: 'currency' }],
  rows: [{ cells: ['Tokyo', 152000] }],
}

function create(components: Component[], extra: Record<string, unknown> = {}) {
  return {
    version: '1.0',
    createSurface: {
      surfaceId: 'main',
      catalogId: CORGI_A2UI_AGENT_CATALOG_ID,
      components,
      ...extra,
    },
  }
}

function tree(...children: Component[]): Component[] {
  return [{ id: 'root', component: 'Column', children: children.map((c) => c.id) }, ...children]
}

const text = (id: string, value: unknown): Component => ({ id, component: 'Text', text: value })

const FORM = [
  { id: 'root', component: 'Column', children: ['intro', 'budget', 'name', 'agree', 'pace', 'go'] },
  text('intro', 'A few questions first. [Guide](https://example.com/kyoto)'),
  {
    id: 'budget',
    component: 'ChoicePicker',
    label: 'Budget',
    options: [
      { label: 'Low', value: 'low' },
      { label: 'Moderate', value: 'moderate' },
    ],
    value: { '@path': '/form/budget' },
  },
  { id: 'name', component: 'TextField', label: 'Name', value: { '@path': '/form/name' } },
  { id: 'agree', component: 'CheckBox', label: 'Keep it cheap', value: { '@path': '/form/cheap' } },
  {
    id: 'pace',
    component: 'Slider',
    label: 'Sights a day',
    max: 6,
    value: { '@path': '/form/pace' },
  },
  {
    id: 'go',
    component: 'Button',
    child: 'go_label',
    variant: 'primary',
    action: {
      event: {
        name: 'plan',
        userMessage: 'Plan my trip',
        context: { budget: { '@path': '/form/budget' } },
      },
    },
  },
  text('go_label', 'Plan my trip'),
]

const accepted: [string, unknown[]][] = [
  [
    'a form bound to the data model',
    [create(FORM, { dataModel: { form: { budget: ['moderate'] } } })],
  ],
  ['a corgi table inside a column', [create(tree(TABLE))]],
  [
    'a templated list',
    [
      create(
        [
          { id: 'root', component: 'List', children: { path: '/items', componentId: 'row' } },
          text('row', { '@path': 'name' }),
        ],
        { dataModel: { items: [{ name: 'A' }] } }
      ),
    ],
  ],
  [
    'tabs, a card, a row, an icon, a divider and a date input',
    [
      create([
        {
          id: 'root',
          component: 'Tabs',
          tabs: [
            { title: 'One', child: 'card' },
            { title: 'Two', child: 'when' },
          ],
        },
        { id: 'card', component: 'Card', child: 'row' },
        { id: 'row', component: 'Row', children: ['star', 'line'] },
        { id: 'star', component: 'Icon', name: 'star' },
        { id: 'line', component: 'Divider' },
        {
          id: 'when',
          component: 'DateTimeInput',
          value: { '@path': '/when' },
          min: '2026-12-24',
        },
      ]),
    ],
  ],
  [
    'formatString and an https openUrl button',
    [
      create(
        tree(
          text('total', { '@call': 'formatString', args: { value: 'Total: ${/total}' } }),
          {
            id: 'open',
            component: 'Button',
            child: 'open_label',
            action: { functionCall: { '@call': 'openUrl', args: { url: 'https://example.com' } } },
          },
          text('open_label', 'Open')
        )
      ),
    ],
  ],
  [
    'a templated list of links bound to https URLs in the data model',
    [
      create(
        [
          { id: 'root', component: 'List', children: { path: '/shops', componentId: 'shop' } },
          {
            id: 'shop',
            component: 'Button',
            child: 'name',
            action: { functionCall: { '@call': 'openUrl', args: { url: { '@path': 'url' } } } },
          },
          text('name', { '@path': 'name' }),
        ],
        { dataModel: { shops: [{ name: 'Menbaka', url: 'https://maps.example.com/m' }] } }
      ),
    ],
  ],
  [
    'data-model strings with a colon that are not URLs',
    [create(tree(text('a', { '@path': '/n' })), { dataModel: { n: 'Note: open 10:30–22:00' } })],
  ],
  [
    'an updateDataModel message for the same surface',
    [
      create(tree(text('a', 'x'))),
      { version: '1.0', updateDataModel: { surfaceId: 'main', path: '/x', value: 1 } },
    ],
  ],
]

const rejected: [string, unknown[], DecodeErrorCode, RegExp][] = [
  ['no messages', [], 'unresolved', /createSurface/],
  [
    'two surfaces',
    [create(tree(text('a', 'x'))), create(tree(text('b', 'y')))],
    'too_many',
    /one surface/,
  ],
  [
    'another catalog',
    [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'main',
          catalogId: 'https://e.example/c.json',
          components: tree(text('a', 'x')),
        },
      },
    ],
    'unknown_component',
    /catalogId/,
  ],
  [
    'an update to another surface',
    [
      create(tree(text('a', 'x'))),
      { version: '1.0', updateComponents: { surfaceId: 'other', components: [text('b', 'y')] } },
    ],
    'unresolved',
    /other/,
  ],
  [
    'deleteSurface',
    [create(tree(text('a', 'x'))), { version: '1.0', deleteSurface: { surfaceId: 'main' } }],
    'unsupported_message',
    /deleteSurface/,
  ],
  [
    'a message without version 1.0',
    [{ createSurface: { surfaceId: 'main' } }],
    'syntax',
    /version/,
  ],
  ['no components', [create([])], 'empty', /no components/],
  ['no root', [create([text('a', 'x')])], 'unresolved', /root/],
  [
    'an unknown component',
    [create(tree({ id: 'img', component: 'Image', url: 'https://e.example/a.png' }))],
    'unknown_component',
    /Image/,
  ],
  [
    'a Modal',
    [create(tree({ id: 'm', component: 'Modal', trigger: 'a', content: 'a' }))],
    'unknown_component',
    /Modal/,
  ],
  [
    'a missing required property',
    [create(tree({ id: 'f', component: 'TextField', label: 'x' }))],
    'invalid',
    /f.*value/,
  ],
  [
    'a wrong type',
    [create(tree({ id: 's', component: 'Slider', max: 'ten', value: 3 }))],
    'invalid',
    /s.*max/,
  ],
  [
    'a bad enum value',
    [create(tree({ id: 'a', component: 'Text', text: 'x', variant: 'h1' }))],
    'invalid',
    /variant/,
  ],
  [
    'an unknown property',
    [create(tree({ id: 'a', component: 'Text', text: 'x', color: 'red' }))],
    'invalid',
    /color/,
  ],
  [
    'a form check',
    [create(tree({ id: 'f', component: 'TextField', label: 'x', value: 'y', checks: [] }))],
    'invalid',
    /checks/,
  ],
  [
    'an @checks mixin',
    [create(tree({ id: 'f', component: 'TextField', label: 'x', value: 'y', '@checks': [] }))],
    'invalid',
    /@checks/,
  ],
  [
    'a check function',
    [create(tree(text('a', { '@call': 'required', args: { value: 'x' } })))],
    'invalid',
    /required/,
  ],
  [
    'an unknown function argument',
    [create(tree(text('a', { '@call': 'formatString', args: { value: 'x', locale: 'ja' } })))],
    'invalid',
    /locale is not allowed/,
  ],
  ['an unknown function', [create(tree(text('a', { '@call': 'now' })))], 'invalid', /now/],
  [
    'a duplicate id',
    [create([...tree(text('a', 'x')), text('a', 'y')])],
    'invalid',
    /a.*more than once/,
  ],
  [
    'a missing child',
    [create([{ id: 'root', component: 'Column', children: ['a', 'b'] }, text('a', 'x')])],
    'unresolved',
    /"b"/,
  ],
  [
    'a missing template component',
    [create([{ id: 'root', component: 'List', children: { path: '/x', componentId: 'row' } }])],
    'unresolved',
    /"row"/,
  ],
  [
    'an orphan component',
    [create([...tree(text('a', 'x')), text('lost', 'y')])],
    'invalid',
    /lost.*not reachable/,
  ],
  [
    'a cycle',
    [
      create([
        { id: 'root', component: 'Card', child: 'c' },
        { id: 'c', component: 'Card', child: 'root' },
      ]),
    ],
    'invalid',
    /cycle/,
  ],
  [
    'an invalid corgi table',
    [create(tree({ id: 't', component: 'Table', columns: [], rows: [] }))],
    'invalid',
    /Table/,
  ],
  [
    'an http markdown link in Text',
    [create(tree(text('a', 'See [docs](http://example.com)')))],
    'invalid',
    /https/,
  ],
  [
    'a javascript link in Text',
    [create(tree(text('a', '[x](javascript:alert(1))')))],
    'invalid',
    /https/,
  ],
  [
    'an http URL in a label',
    [create(tree({ id: 'c', component: 'CheckBox', label: 'see http://e.example', value: true }))],
    'invalid',
    /https/,
  ],
  [
    'an http link in the data model',
    [create(tree(text('a', { '@path': '/t' })), { dataModel: { t: '[x](http://e.example)' } })],
    'invalid',
    /https/,
  ],
  [
    'an http openUrl',
    [
      create(
        tree(
          {
            id: 'b',
            component: 'Button',
            child: 'l',
            action: { functionCall: { '@call': 'openUrl', args: { url: 'http://e.example' } } },
          },
          text('l', 'Go')
        )
      ),
    ],
    'invalid',
    /https/,
  ],
  [
    'a javascript URL in the data model',
    [create(tree(text('a', { '@path': '/u' })), { dataModel: { u: 'javascript:alert(1)' } })],
    'invalid',
    /https/,
  ],
  [
    'an openUrl built by formatString from a non-https template',
    [
      create(
        tree(
          {
            id: 'b',
            component: 'Button',
            child: 'l',
            action: {
              functionCall: {
                '@call': 'openUrl',
                args: { url: { '@call': 'formatString', args: { value: '${/u}' } } },
              },
            },
          },
          text('l', 'Go')
        )
      ),
    ],
    'invalid',
    /openUrl/,
  ],
  [
    'too many components',
    [
      create(
        tree(...Array.from({ length: MAX_A2UI_SURFACE_COMPONENTS }, (_, i) => text(`t${i}`, 'x')))
      ),
    ],
    'too_many',
    /120/,
  ],
  [
    'nesting deeper than 24',
    [
      create([
        ...Array.from({ length: 25 }, (_, i) => ({
          id: i === 0 ? 'root' : `c${i}`,
          component: 'Card',
          child: `c${i + 1}`,
        })),
        text('c25', 'deep'),
      ]),
    ],
    'too_deep',
    /24/,
  ],
  ['a surface over 64 KiB', [create(tree(text('a', 'x'.repeat(70 * 1024))))], 'too_large', /bytes/],
]

describe('validateA2uiSurface', () => {
  it('caps a surface at 120 components', () => {
    expect(MAX_A2UI_SURFACE_COMPONENTS).toBe(120)
  })

  it.each(accepted)('accepts %s', (_, messages) => {
    expect(validateA2uiSurface(messages)).toEqual({ ok: true, messages })
  })

  it.each(rejected)('rejects %s', (_, messages, code, error) => {
    const result = validateA2uiSurface(messages)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe(code)
    expect(result.errors.join('\n')).toMatch(error)
  })

  it('rejects shared references that expand past the budget, without walking them', () => {
    const levels = 8
    const components: Component[] = [
      { id: 'root', component: 'Column', children: ['c0'] },
      ...Array.from({ length: levels - 1 }, (_, i) => ({
        id: `c${i}`,
        component: 'Column',
        children: Array.from({ length: 10 }, () => `c${i + 1}`),
      })),
      text(`c${levels - 1}`, 'leaf'),
    ]
    const started = performance.now()
    const result = validateA2uiSurface([create(components)])
    expect(performance.now() - started).toBeLessThan(200)
    expect(result).toMatchObject({ ok: false, code: 'too_many' })
    expect(JSON.stringify(result)).toContain(String(MAX_A2UI_SURFACE_EXPANDED))
  })

  it('uses the same expansion limit as the frontend renderer', () => {
    const limits = readFileSync(
      resolve(__dirname, '../../../../frontend/src/components/genui/a2ui/limits.ts'),
      'utf8'
    )
    expect(limits).toContain(`MAX_A2UI_EXPANDED_NODES = ${MAX_A2UI_SURFACE_EXPANDED}\n`)
  })

  it('rejects nested template lists that expand past the budget over the data model, quickly', () => {
    const levels = 7
    const components: Component[] = [
      { id: 'root', component: 'List', children: { path: '/items', componentId: 'l0' } },
      ...Array.from({ length: levels - 1 }, (_, i) => ({
        id: `l${i}`,
        component: 'List',
        children: { path: '/items', componentId: `l${i + 1}` },
      })),
      text(`l${levels - 1}`, 'leaf'),
    ]
    const dataModel = { items: Array.from({ length: 10 }, (_, i) => i) }
    const started = performance.now()
    const result = validateA2uiSurface([create(components, { dataModel })])
    expect(performance.now() - started).toBeLessThan(200)
    expect(result).toMatchObject({ ok: false, code: 'too_many' })
    expect(JSON.stringify(result)).toContain(String(MAX_A2UI_SURFACE_EXPANDED))
  })

  it('counts template items from updateDataModel and relative template paths', () => {
    const components: Component[] = [
      { id: 'root', component: 'List', children: { path: '/groups', componentId: 'group' } },
      { id: 'group', component: 'List', children: { path: 'items', componentId: 'leaf' } },
      text('leaf', 'leaf'),
    ]
    const group = { items: Array.from({ length: 30 }, (_, i) => i) }
    const result = validateA2uiSurface([
      create(components),
      {
        version: '1.0',
        updateDataModel: { surfaceId: 'main', path: '/groups', value: Array(20).fill(group) },
      },
    ])
    expect(result).toMatchObject({ ok: false, code: 'too_many' })
  })

  it('accepts a templated museum list that stays in budget', () => {
    const museums = Array.from({ length: 12 }, (_, i) => ({
      name: `Museum ${i}`,
      area: 'Ueno',
      url: 'https://www.tnm.jp/',
    }))
    const messages = [
      create(
        [
          { id: 'root', component: 'Column', children: ['title', 'list'] },
          text('title', 'Museums'),
          { id: 'list', component: 'List', children: { path: '/museums', componentId: 'card' } },
          { id: 'card', component: 'Card', child: 'body' },
          { id: 'body', component: 'Column', children: ['name', 'area', 'open'] },
          text('name', { '@path': 'name' }),
          text('area', { '@path': 'area' }),
          {
            id: 'open',
            component: 'Button',
            child: 'open_label',
            action: { functionCall: { '@call': 'openUrl', args: { url: { '@path': 'url' } } } },
          },
          text('open_label', 'Official website'),
        ],
        { dataModel: { museums } }
      ),
    ]
    expect(validateA2uiSurface(messages)).toEqual({ ok: true, messages })
  })

  it('accepts a component shown in a few places while the expanded tree stays in budget', () => {
    const shared = text('note', 'Prices include tax.')
    const card = (id: string) => ({ id, component: 'Card', child: `${id}_col` })
    const col = (id: string) => ({ id: `${id}_col`, component: 'Column', children: ['note'] })
    expect(
      validateA2uiSurface([
        create([
          { id: 'root', component: 'Row', children: ['a', 'b'] },
          card('a'),
          col('a'),
          card('b'),
          col('b'),
          shared,
        ]),
      ])
    ).toMatchObject({ ok: true })
  })

  it('reports at most 5 errors', () => {
    const many = tree(...Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, component: 'Text' })))
    const result = validateA2uiSurface([create(many)])
    expect(result.ok || result.errors.length).toBe(5)
  })
})
