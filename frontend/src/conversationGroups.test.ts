import { describe, it, expect } from 'vitest'
import { groupByDay } from './conversationGroups'
import type { Conversation } from './types'

const now = new Date(2026, 11, 28, 9, 30)

function conv(id: string, updatedAt: Date): Conversation {
  return { id, title: id, lastMessage: '', updatedAt: updatedAt.toISOString() }
}

function labelsAndIds(conversations: Conversation[]) {
  return groupByDay(conversations, now).map((g) => [g.label, g.items.map((c) => c.id)])
}

describe('groupByDay', () => {
  it("puts today's, this week's and older conversations under their headings", () => {
    const conversations = [
      conv('today', new Date(2026, 11, 28, 0, 5)),
      conv('week', new Date(2026, 11, 22, 12, 0)),
      conv('older', new Date(2026, 11, 20, 23, 0)),
    ]
    expect(labelsAndIds(conversations)).toEqual([
      ['Today', ['today']],
      ['Previous 7 days', ['week']],
      ['Older', ['older']],
    ])
  })

  it('omits empty groups', () => {
    expect(labelsAndIds([conv('older', new Date(2025, 0, 1))])).toEqual([['Older', ['older']]])
    expect(labelsAndIds([])).toEqual([])
  })

  it('counts a conversation from yesterday 23:59 local time as Previous 7 days', () => {
    expect(labelsAndIds([conv('late', new Date(2026, 11, 27, 23, 59))])).toEqual([
      ['Previous 7 days', ['late']],
    ])
  })

  it('keeps the given order inside a group', () => {
    const conversations = [
      conv('b', new Date(2026, 11, 28, 9, 0)),
      conv('a', new Date(2026, 11, 28, 8, 0)),
    ]
    expect(labelsAndIds(conversations)).toEqual([['Today', ['b', 'a']]])
  })
})
