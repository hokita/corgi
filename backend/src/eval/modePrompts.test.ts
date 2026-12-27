import { describe, expect, it } from 'vitest'
import modePrompts from './modePrompts.json'
import type { ModePrompt } from './evalTurn'

const prompts = modePrompts as ModePrompt[]

describe('the mode eval prompt set', () => {
  it('has unique ids numbered P01 upwards', () => {
    expect(prompts.map((p) => p.id)).toEqual(
      prompts.map((_, i) => `P${String(i + 1).padStart(2, '0')}`)
    )
  })

  it('counts every prompt except P10 toward the UI-turn target, P11 included', () => {
    expect(prompts.filter((p) => p.uiSuited).map((p) => p.id)).toEqual([
      'P01',
      'P02',
      'P03',
      'P04',
      'P05',
      'P06',
      'P07',
      'P08',
      'P09',
      'P11',
    ])
  })

  it('asks for an architecture diagram, so Diagram is drawn in every run', () => {
    expect(prompts).toContainEqual({
      id: 'P11',
      category: 'diagram',
      text: 'What is the BFF (Backend for Frontend) pattern? Show how the pieces connect.',
      uiSuited: true,
    })
  })
})
