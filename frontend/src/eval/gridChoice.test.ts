import { describe, expect, it } from 'vitest'
import { gridChoice } from './gridChoice'

const files = ['../../eval-data/20261223-150405.json', '../../eval-data/baseline.json']

describe('gridChoice', () => {
  it('picks the grid named in ?grid=, run r1 and not blind by default', () => {
    expect(gridChoice(files, '?grid=baseline')).toEqual({
      file: '../../eval-data/baseline.json',
      names: ['20261223-150405', 'baseline'],
      run: 'r1',
      blind: false,
    })
  })

  it('falls back to the last grid by name and reads run and blind', () => {
    expect(gridChoice(files, '?run=r2&blind=1')).toMatchObject({
      file: '../../eval-data/baseline.json',
      run: 'r2',
      blind: true,
    })
  })

  it('has no file when there are no grids or the name is unknown', () => {
    expect(gridChoice([], '').file).toBeUndefined()
    expect(gridChoice(files, '?grid=missing').file).toBeUndefined()
  })
})
