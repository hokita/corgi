import { describe, expect, it } from 'vitest'
import { gridEntries, parseEvalArgs, promptTexts, unrunnableModes } from './evalCli'
import type { ModePrompt } from './evalTurn'
import type { EvalRecord } from './summarize'
import type { OutputFormat } from '../ui/formats/types'

const now = new Date('2026-12-23T15:04:05Z')

const prompts: ModePrompt[] = [
  { id: 'P01', category: 'table', text: 'rents', uiSuited: true },
  { id: 'P10', category: 'study', text: 'quiz', uiSuited: false },
]

describe('parseEvalArgs', () => {
  it('defaults to every enabled mode, 1 run on the named prompts and stamped output paths', () => {
    expect(parseEvalArgs(['--prompts', 'P01'], ['tools', 'openui', 'a2ui'], now)).toEqual({
      kind: 'run',
      modes: ['tools', 'openui', 'a2ui'],
      runs: 1,
      promptIds: ['P01'],
      outDir: 'eval-out/20261223-150405',
      gridFile: '../frontend/eval-data/20261223-150405.json',
      models: { chat: 'gemini-3.6-flash', suggestions: 'gemini-2.5-flash-lite' },
    })
  })

  it('runs the chat and suggestion models given by flag', () => {
    expect(
      parseEvalArgs(
        [
          '--full-grid',
          '--chat-model',
          'gemini-helium',
          '--suggestion-model',
          'gemini-3.5-flash-lite',
        ],
        ['tools'],
        now
      )
    ).toMatchObject({
      models: { chat: 'gemini-helium', suggestions: 'gemini-3.5-flash-lite' },
    })
  })

  it('counts prompt sizes with the chat model given by flag', () => {
    expect(
      parseEvalArgs(['--prompt-sizes', '--chat-model', 'gemini-helium'], ['tools'], now)
    ).toMatchObject({ kind: 'prompt-sizes', models: { chat: 'gemini-helium' } })
  })

  it('refuses --title-model on a chat run, which generates no titles', () => {
    expect(() =>
      parseEvalArgs(['--full-grid', '--title-model', 'gemini-3.5-flash-lite'], ['tools'], now)
    ).toThrow('--title-model applies to --replay only')
  })

  it.each(['--chat-model', '--suggestion-model'])('refuses an empty %s', (flag) => {
    expect(() => parseEvalArgs(['--full-grid', flag, ''], ['tools'], now)).toThrow(
      `${flag} needs a model ID`
    )
  })

  it.each([
    [['--full-grid', '--chat-model', 'gemini-3.1-pro-preview'], '--chat-model'],
    [['--full-grid', '--suggestion-model', 'gemini-3.1-pro-preview'], '--suggestion-model'],
    [['--replay', 'eval-out/a', '--title-model', 'gemini-3.1-pro-preview'], '--title-model'],
    [
      ['--replay', 'eval-out/a', '--suggestion-model', 'gemini-3.1-pro-preview'],
      '--suggestion-model',
    ],
  ])('refuses a model with no price: %j', (argv, flag) => {
    expect(() => parseEvalArgs(argv, ['tools'], now)).toThrow(
      `${flag} gemini-3.1-pro-preview has no price in MODEL_PRICES (backend/src/eval/cost.ts); add its USD per 1M input and output tokens first`
    )
  })

  it('requires named prompts unless the full grid is asked for', () => {
    expect(() => parseEvalArgs([], ['tools'], now)).toThrow(
      'Pass --prompts P01,P02 for a targeted run, or --full-grid for all prompts × 3 runs'
    )
  })

  it('runs every prompt 3 times for --full-grid', () => {
    expect(parseEvalArgs(['--full-grid'], ['tools'], now)).toMatchObject({
      runs: 3,
      promptIds: [],
    })
  })

  it.each([[['--full-grid', '--prompts', 'P01']], [['--full-grid', '--runs', '2']]])(
    'refuses --full-grid with a narrower size: %j',
    (argv) => {
      expect(() => parseEvalArgs(argv, ['tools'], now)).toThrow(
        '--full-grid runs all prompts 3 times; drop --prompts and --runs'
      )
    }
  )

  it('reads the approved amount', () => {
    expect(
      parseEvalArgs(['--prompts', 'P01', '--approve-usd', '0.25'], ['tools'], now)
    ).toMatchObject({ approveUsd: 0.25 })
  })

  it.each(['0', '-1', 'abc', ''])('rejects an approved amount of %j', (value) => {
    expect(() =>
      parseEvalArgs(['--prompts', 'P01', '--approve-usd', value], ['tools'], now)
    ).toThrow('--approve-usd must be a positive amount in USD')
  })

  it('reads modes, runs, prompts and paths', () => {
    expect(
      parseEvalArgs(
        [
          '--modes',
          'openui',
          '--runs',
          '1',
          '--prompts',
          'P03,P04',
          '--out',
          'x',
          '--grid',
          'g.json',
        ],
        ['tools', 'openui'],
        now
      )
    ).toMatchObject({
      modes: ['openui'],
      runs: 1,
      promptIds: ['P03', 'P04'],
      outDir: 'x',
      gridFile: 'g.json',
    })
  })

  it('rejects a mode the server has not enabled', () => {
    expect(() => parseEvalArgs(['--modes', 'a2ui'], ['tools'], now)).toThrow(/a2ui/)
  })

  it('rejects a run count that is not a positive integer', () => {
    expect(() => parseEvalArgs(['--runs', '0'], ['tools'], now)).toThrow(/--runs/)
  })

  it('rejects an unknown flag', () => {
    expect(() => parseEvalArgs(['--bogus'], ['tools'], now)).toThrow(/--bogus/)
  })

  it('switches to prompt sizes', () => {
    expect(parseEvalArgs(['--prompt-sizes'], ['tools', 'openui'], now)).toEqual({
      kind: 'prompt-sizes',
      modes: ['tools', 'openui'],
      models: { chat: 'gemini-3.6-flash', suggestions: 'gemini-2.5-flash-lite' },
    })
  })

  it('rebuilds the grid file while summarizing when --grid is given', () => {
    expect(
      parseEvalArgs(
        ['--summarize', 'eval-out/a', '--grid', '../frontend/eval-data/a.json'],
        ['tools'],
        now
      )
    ).toEqual({ kind: 'summarize', outDir: 'eval-out/a', gridFile: '../frontend/eval-data/a.json' })
  })

  it('leaves out unparsed UI answers only with --allow-unparsed', () => {
    expect(
      parseEvalArgs(['--summarize', 'eval-out/a', '--allow-unparsed'], ['tools'], now)
    ).toEqual({ kind: 'summarize', outDir: 'eval-out/a', allowUnparsed: true })
  })

  it('switches to summarizing an existing output directory', () => {
    expect(parseEvalArgs(['--summarize', 'eval-out/a'], ['tools'], now)).toEqual({
      kind: 'summarize',
      outDir: 'eval-out/a',
    })
  })
})

describe('parseEvalArgs --replay', () => {
  it('replays every mode of a run folder on the production title and suggestion models by default', () => {
    expect(parseEvalArgs(['--replay', 'eval-out/a'], ['tools'], now)).toEqual({
      kind: 'replay',
      inDir: 'eval-out/a',
      outDir: 'eval-out/replay-20261223-150405',
      modes: ['tools', 'openui', 'a2ui'],
      models: { title: 'gemini-2.5-flash-lite', suggestions: 'gemini-2.5-flash-lite' },
    })
  })

  it('reads the models, modes, output folder and approved amount', () => {
    expect(
      parseEvalArgs(
        [
          '--replay',
          'eval-out/a',
          '--title-model',
          'gemini-3.5-flash-lite',
          '--suggestion-model',
          'gemini-3.5-flash-lite',
          '--modes',
          'tools',
          '--out',
          'eval-out/r',
          '--approve-usd',
          '0.5',
        ],
        ['tools'],
        now
      )
    ).toMatchObject({
      modes: ['tools'],
      outDir: 'eval-out/r',
      approveUsd: 0.5,
      models: { title: 'gemini-3.5-flash-lite', suggestions: 'gemini-3.5-flash-lite' },
    })
  })

  it('replays a mode GENUI_OUTPUT_MODES leaves off, since no chat turn runs', () => {
    expect(
      parseEvalArgs(['--replay', 'eval-out/a', '--modes', 'a2ui'], ['tools'], now)
    ).toMatchObject({ modes: ['a2ui'] })
  })

  it('refuses a mode that does not exist', () => {
    expect(() =>
      parseEvalArgs(['--replay', 'eval-out/a', '--modes', 'html'], ['tools'], now)
    ).toThrow('Mode html does not exist')
  })

  it.each([
    [['--prompts', 'P03'], '--prompts'],
    [['--runs', '2'], '--runs'],
    [['--full-grid'], '--full-grid'],
    [['--grid', 'grid.json'], '--grid'],
  ])('refuses %j, which would not narrow what a replay sends', (extra, flag) => {
    expect(() => parseEvalArgs(['--replay', 'eval-out/a', ...extra], ['tools'], now)).toThrow(
      `${flag} does not apply to --replay; it replays every stored turn of --modes`
    )
  })

  it.each(['eval-out/a', 'eval-out/a/', './eval-out/a'])(
    'refuses --out %s, the run folder it replays',
    (outDir) => {
      expect(() =>
        parseEvalArgs(['--replay', 'eval-out/a', '--out', outDir], ['tools'], now)
      ).toThrow(
        '--out is the --replay folder; replay.json there would be read as a turn record. Pick another --out or leave it off'
      )
    }
  )

  it('refuses --chat-model, which a replay never calls', () => {
    expect(() =>
      parseEvalArgs(['--replay', 'eval-out/a', '--chat-model', 'gemini-helium'], ['tools'], now)
    ).toThrow('--chat-model does not apply to --replay')
  })
})

describe('promptTexts', () => {
  const fake: OutputFormat = {
    mode: 'openui',
    fence: 'openui-lang',
    label: 'OpenUI Lang',
    prompt: (components) => `OPENUI for ${components.join(',')}`,
    decode: () => ({ ok: true, items: [] }),
  }

  it('uses the render tool specs for tools and the format prompt for a text mode', () => {
    const texts = promptTexts(['tools', 'openui'], ['table'], { openui: fake })
    expect(texts[0].mode).toBe('tools')
    expect(JSON.parse(texts[0].text)[0]).toMatchObject({ name: 'render_table' })
    expect(texts[1]).toEqual({ mode: 'openui', text: 'OPENUI for table' })
  })

  it('skips a text mode without a format', () => {
    expect(promptTexts(['a2ui'], ['table'], {})).toEqual([])
  })
})

describe('gridEntries', () => {
  it('pairs each record with its prompt text and stored message, without the raw items', () => {
    const record: EvalRecord = {
      id: 'P01',
      mode: 'openui',
      run: 'r1',
      metrics: null,
      items: ['Hi'],
      message: { content: 'Hi', parts: [] },
    }
    expect(gridEntries([record], prompts)).toEqual([
      {
        id: 'P01',
        mode: 'openui',
        run: 'r1',
        prompt: 'rents',
        message: { content: 'Hi', parts: [] },
      },
    ])
  })
})

describe('unrunnableModes', () => {
  it('names the modes the loop would run as tools instead', () => {
    const loop = { effectiveMode: (mode: string) => (mode === 'a2ui' ? 'a2ui' : 'tools') } as const
    expect(unrunnableModes(['tools', 'openui', 'a2ui'], loop as never)).toEqual(['openui'])
  })

  it('is empty when every mode runs as asked', () => {
    expect(unrunnableModes(['tools', 'openui'], { effectiveMode: (mode) => mode })).toEqual([])
  })
})
