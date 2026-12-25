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

  it('asks for an architecture diagram, so Diagram is drawn in every run', () => {
    expect(prompts).toContainEqual({
      id: 'P11',
      category: 'diagram',
      text: 'What is the BFF (Backend for Frontend) pattern? Show how the pieces connect.',
      uiSuited: true,
    })
  })
})
