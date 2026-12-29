import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_FALLBACK_SOURCE_CHARS,
  failedBlock,
  fallbackFence,
  hiddenSource,
  renderBlock,
  renderHeld,
} from './blockRenderer'
import { RenderSession } from './renderTools'
import { MAX_UI_PARTS } from './limits'
import type { Decoded, OutputFormat } from '../ui/formats/types'
import type { StreamItem } from '../providers/AIProvider'
import type { ChartProps, TableProps } from '../ui/shared/catalog'
import { openUILibraryFormat } from '../ui/formats/openuiLibrary'
import { a2uiAgentFormat } from '../ui/formats/a2uiAgent'

const table: TableProps = {
  title: 'Rent',
  columns: [
    { label: 'City', align: null, format: null },
    { label: 'Yen', align: null, format: 'currency' },
  ],
  rows: [{ cells: ['Tokyo', 152000] }],
  caption: null,
}

const chart: ChartProps = {
  kind: 'bar',
  title: 'Rent',
  x: { label: 'City', type: 'category', values: ['Tokyo', 'Osaka'] },
  series: [{ label: 'Rent', values: [152000, 98000] }],
  yLabel: null,
  unit: null,
  stacked: null,
}

function format(decoded: Decoded): OutputFormat {
  return {
    mode: 'openui',
    fence: 'openui-lang',
    label: 'OpenUI Lang',
    prompt: () => '',
    decode: () => decoded,
  }
}

const noData = { hasData: false }

function notices(items: StreamItem[]) {
  return items.filter((i) => typeof i !== 'string' && i.type === 'notice')
}

function texts(items: StreamItem[]): string {
  return items.filter((i): i is string => typeof i === 'string').join('')
}

describe('renderBlock', () => {
  it('turns a valid table into one ui item', () => {
    const result = renderBlock(
      'src',
      format({ ok: true, items: [{ component: 'table', args: table }] }),
      new RenderSession(['table']),
      noData
    )
    expect(result.rendered).toBe(1)
    expect(result.failures).toEqual([])
    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({ type: 'ui', component: 'table' })
  })

  it('shows a decode failure as a notice and the fenced source', () => {
    const result = renderBlock(
      'root = Stack([',
      format({ ok: false, code: 'syntax', errors: ['bad'] }),
      new RenderSession(['table']),
      noData
    )
    expect(result.failures).toEqual(['syntax'])
    expect(result.rendered).toBe(0)
    expect(notices(result.items)).toEqual([
      {
        type: 'notice',
        kind: 'ui_fallback',
        text: "Couldn't show this as UI (the OpenUI Lang block was invalid), so here it is as text.",
      },
    ])
    expect(texts(result.items)).toContain('```\nroot = Stack([\n```')
  })

  it('names the component and reports invalid props as "invalid"', () => {
    const result = renderBlock(
      'src',
      format({
        ok: true,
        items: [{ component: 'table', args: { ...table, rows: [{ cells: ['x'] }] } }],
      }),
      new RenderSession(['table']),
      noData
    )
    expect(result.failures).toEqual(['invalid'])
    expect(notices(result.items)[0]).toMatchObject({
      text: "Couldn't show this as a table (the OpenUI Lang block was invalid), so here it is as text.",
    })
    expect(texts(result.items)).toContain('src')
  })

  it('refuses a chart without data and says why', () => {
    const result = renderBlock(
      'src',
      format({ ok: true, items: [{ component: 'chart', args: chart }] }),
      new RenderSession(['chart']),
      noData
    )
    expect(result.failures).toEqual(['refused'])
    expect(notices(result.items)[0]).toMatchObject({
      text: "Couldn't show this as a chart (its numbers did not come from this conversation), so here it is as text.",
    })
  })

  it('keeps the valid components of a block and falls back once for the rest', () => {
    const result = renderBlock(
      'src',
      format({
        ok: true,
        items: [
          { component: 'table', args: table },
          { component: 'chart', args: chart },
        ],
      }),
      new RenderSession(['table', 'chart']),
      noData
    )
    expect(result.rendered).toBe(1)
    expect(result.failures).toEqual(['refused'])
    expect(result.items[0]).toMatchObject({ type: 'ui', component: 'table' })
    expect(notices(result.items)).toHaveLength(1)
  })

  it('records every failing component of a block in order but shows one notice', () => {
    const badTable = { ...table, rows: [{ cells: ['x'] }] }
    const result = renderBlock(
      'src',
      format({
        ok: true,
        items: [
          { component: 'table', args: badTable },
          { component: 'table', args: table },
          { component: 'table', args: badTable },
          { component: 'chart', args: chart },
        ],
      }),
      new RenderSession(['table', 'chart']),
      noData
    )
    expect(result.rendered).toBe(1)
    expect(result.failures).toEqual(['invalid', 'invalid', 'refused'])
    expect(notices(result.items)).toHaveLength(1)
  })

  it('shows a valid component past the part cap as its fallback text without a failure', () => {
    const session = new RenderSession(['table'])
    for (let i = 0; i < MAX_UI_PARTS; i++) session.accept('table', table, noData)
    const result = renderBlock(
      'src',
      format({ ok: true, items: [{ component: 'table', args: table }] }),
      session,
      noData
    )
    expect(result.failures).toEqual([])
    expect(result.overflow).toBe(1)
    expect(result.rendered).toBe(0)
    expect(texts(result.items)).toContain('Tokyo')
    expect(texts(result.items)).not.toContain('src')
  })

  it('shows a source with an HTML tag only inside the fence', () => {
    const source = 'root = Stack([Table(null, [{label: "<img src=x onerror=alert(1)>"}], [])])'
    const result = renderBlock(
      source,
      format({ ok: false, code: 'syntax', errors: [] }),
      new RenderSession(['table']),
      noData
    )
    const text = texts(result.items)
    const fenced = text.match(/```\n([\s\S]*?)\n```/)
    expect(fenced?.[1]).toBe(source)
    expect(text.replace(fenced![0], '')).not.toContain('<img')
  })
})

describe('renderBlock with the OpenUI library format', () => {
  const source = 'root = Card([CardHeader("Kyoto ramen")])'

  it('turns a valid program into one openui ui item', () => {
    const result = renderBlock(source, openUILibraryFormat, new RenderSession([]), {
      hasData: false,
    })
    expect(result).toMatchObject({ rendered: 1, failures: [], overflow: 0 })
    expect(result.items).toEqual([
      {
        type: 'ui',
        component: 'openui',
        version: 1,
        props: { source },
        fallbackText: 'Kyoto ramen',
      },
    ])
  })

  it('shows a program that breaks the link policy as a notice and its text version, keeping the source out of sight', () => {
    const bad =
      'root = Card([h, b])\nh = CardHeader("Shops")\nb = Buttons([Button("Go", @OpenUrl("http://x"))])'
    const result = renderBlock(bad, openUILibraryFormat, new RenderSession([]), {
      hasData: false,
    })
    expect(result.failures).toEqual(['invalid'])
    expect(result.items).toEqual([
      {
        type: 'notice',
        kind: 'ui_fallback',
        text: "Couldn't show this as UI, so here is a text version.",
        source: bad,
        fallbackText: 'Shops\n\nGo',
      },
    ])
  })

  it('shows only the notice when the block has no text version', () => {
    const result = renderBlock(
      'root = Card([[[ ))) = =',
      openUILibraryFormat,
      new RenderSession([]),
      {
        hasData: false,
      }
    )
    expect(result.items).toEqual([
      {
        type: 'notice',
        kind: 'ui_fallback',
        text: "Couldn't show this as UI, so here is a text version.",
        source: 'root = Card([[[ ))) = =',
      },
    ])
  })

  it('refuses a card with Flashcards and no study material, and says why', () => {
    const deck = 'root = Card([Flashcards("get", [{front: "get up", back: "rise from bed"}])])'
    const result = renderBlock(deck, openUILibraryFormat, new RenderSession([]), {
      hasData: true,
    })
    expect(result.failures).toEqual(['refused'])
    expect(result.rendered).toBe(0)
    expect(result.items[0]).toMatchObject({
      text: "Couldn't show this as a card (there was no study material in this conversation), so here is a text version.",
      source: deck,
    })
    expect(JSON.stringify(result.items)).not.toContain('```')
  })

  it('names a card when the program does not fit in the message', () => {
    const big = `root = Card([TextContent("${'x'.repeat(60 * 1024)}")])`
    const session = new RenderSession([], 10)
    let result = renderBlock(big, openUILibraryFormat, session, { hasData: false })
    for (let i = 0; i < 10 && result.failures.length === 0; i++) {
      result = renderBlock(big, openUILibraryFormat, session, { hasData: false })
    }
    expect(result.failures).toEqual(['over_budget'])
    expect(result.items[0]).toMatchObject({
      text: "Couldn't show this as a card (this message has no room left), so here is a text version.",
    })
    expect(JSON.stringify(result.items)).not.toContain('```')
  })
})

describe('a text-version format whose decode throws', () => {
  it('shows the notice alone, never the source as code', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const throwing: OutputFormat = {
      ...format({ ok: true, items: [] }),
      textVersions: true,
      decode: () => {
        throw new TypeError('boom')
      },
    }
    const result = renderBlock('root = x', throwing, new RenderSession([]), noData)
    expect(result.items).toEqual([
      {
        type: 'notice',
        kind: 'ui_fallback',
        text: "Couldn't show this as UI, so here is a text version.",
        source: 'root = x',
      },
    ])
  })
})

describe('renderBlock with the A2UI agent format', () => {
  it('gives a refused surface the text version of its bound surface (Codex 5055777997)', () => {
    const source = [
      'surface("answer")',
      'root = Column([items, deck])',
      '$/rows = [{summary: "get up: rise"}, {summary: "give up: stop"}]',
      'items = List(_template($/rows, row))',
      'row = Text("$summary")',
      'deck = Flashcards("Verbs", [{front: "get up", back: "rise"}])',
    ].join('\n')
    const result = renderBlock(source, a2uiAgentFormat, new RenderSession([]), { hasData: false })
    expect(result.failures).toEqual(['refused'])
    const [notice] = notices(result.items)
    expect(notice.fallbackText).toContain('get up: rise')
    expect(notice.fallbackText).toContain('give up: stop')
    expect(notice.fallbackText).not.toContain('$summary')
  })
})

describe('failedBlock', () => {
  it('reports an unclosed block as cut off', () => {
    const result = failedBlock('root = ', format({ ok: true, items: [] }), 'unclosed')
    expect(result.failures).toEqual(['unclosed'])
    expect(notices(result.items)[0]).toMatchObject({
      text: "Couldn't show this as UI (the OpenUI Lang block was cut off), so here it is as text.",
    })
  })

  it('reports an oversize block as too large', () => {
    const result = failedBlock('x', format({ ok: true, items: [] }), 'too_large')
    expect(notices(result.items)[0]).toMatchObject({
      text: "Couldn't show this as UI (the OpenUI Lang block was too large), so here it is as text.",
    })
  })
})

describe('hiddenSource', () => {
  it('keeps a source up to 16 KiB as it is', () => {
    const source = 'x'.repeat(16 * 1024)
    expect(hiddenSource(source)).toBe(source)
  })

  it('cuts a longer source to 16 KiB of UTF-8', () => {
    expect(hiddenSource('x'.repeat(20 * 1024))).toHaveLength(16 * 1024)
    const kana = hiddenSource('あ'.repeat(10 * 1024))
    expect(new TextEncoder().encode(kana).length).toBeLessThanOrEqual(16 * 1024)
    expect(kana).toBe('あ'.repeat(Math.floor((16 * 1024) / 3)))
  })

  it('never splits a surrogate pair', () => {
    const emoji = hiddenSource('x' + '😀'.repeat(5000))
    expect(new TextEncoder().encode(emoji).length).toBeLessThanOrEqual(16 * 1024)
    expect(emoji.endsWith('😀')).toBe(true)
  })
})

describe('fallbackFence', () => {
  it('wraps a source containing three backticks in a four-backtick fence', () => {
    expect(fallbackFence('a ``` b')).toBe('````\na ``` b\n````')
  })

  it('uses at least three backticks', () => {
    expect(fallbackFence('a ` b')).toBe('```\na ` b\n```')
  })

  it(`caps the source at ${MAX_FALLBACK_SOURCE_CHARS} characters and appends an ellipsis`, () => {
    expect(MAX_FALLBACK_SOURCE_CHARS).toBe(2000)
    const fence = fallbackFence('x'.repeat(2500))
    expect(fence).toBe('```\n' + 'x'.repeat(2000) + '…\n```')
  })
})

describe('renderBlock when the decoder or validator throws', () => {
  const secret = 'root = Stack([Table("SECRET-CONTENT"'

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function throwingFormat(error: unknown): OutputFormat {
    return {
      ...format({ ok: true, items: [] }),
      decode: () => {
        throw error
      },
    }
  }

  function logged(): string {
    return vi
      .mocked(console.error)
      .mock.calls.map((call) => call.map((arg) => JSON.stringify(arg)).join(' '))
      .join('\n')
  }

  it('turns a decoder exception into the syntax fallback', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const result = renderBlock(
      secret,
      throwingFormat(new RangeError('Maximum call stack size exceeded in SECRET-CONTENT')),
      new RenderSession(['table']),
      noData
    )
    expect(result.failures).toEqual(['syntax'])
    expect(result.rendered).toBe(0)
    expect(notices(result.items)).toEqual([
      {
        type: 'notice',
        kind: 'ui_fallback',
        text: "Couldn't show this as UI (the OpenUI Lang block was invalid), so here it is as text.",
      },
    ])
    expect(texts(result.items)).toContain(secret)
  })

  it('turns a validator exception into the syntax fallback', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const session = new RenderSession(['table'])
    vi.spyOn(session, 'accept').mockImplementation(() => {
      throw new TypeError('bad SECRET-CONTENT')
    })
    const result = renderBlock(
      secret,
      format({ ok: true, items: [{ component: 'table', args: table }] }),
      session,
      noData
    )
    expect(result.failures).toEqual(['syntax'])
    expect(texts(result.items)).toContain(secret)
  })

  it('turns an exception while re-checking a held component into the syntax fallback', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const session = new RenderSession(['chart'])
    vi.spyOn(session, 'accept').mockImplementation(() => {
      throw new TypeError('bad SECRET-CONTENT')
    })
    const result = renderHeld(
      { source: secret, items: [{ component: 'chart', args: chart }], componentFailures: [] },
      format({ ok: true, items: [] }),
      session,
      noData
    )
    expect(result.failures).toEqual(['syntax'])
    expect(texts(result.items)).toContain(secret)
  })

  it('logs only the exception class, never its message or the block content', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    renderBlock(
      secret,
      throwingFormat(new RangeError('Maximum call stack size exceeded in SECRET-CONTENT')),
      new RenderSession(['table']),
      noData
    )
    renderBlock(
      secret,
      throwingFormat('a thrown string with SECRET-CONTENT'),
      new RenderSession(['table']),
      noData
    )
    const log = logged()
    expect(log).toContain('RangeError')
    expect(log).toContain('string')
    expect(log).not.toContain('SECRET')
    expect(log).not.toContain('Maximum call stack')
  })
})
