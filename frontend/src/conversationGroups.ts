import type { Conversation } from './types'

type DayLabel = 'Today' | 'Previous 7 days' | 'Older'

interface DayGroup {
  label: DayLabel
  items: Conversation[]
}

const LABELS: readonly DayLabel[] = ['Today', 'Previous 7 days', 'Older']
const WEEK_DAYS = 7

function daysBefore(now: Date, days: number): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).getTime()
}

function labelFor(updatedAt: Date, now: Date): DayLabel {
  const time = updatedAt.getTime()
  if (time >= daysBefore(now, 0)) return 'Today'
  if (time >= daysBefore(now, WEEK_DAYS)) return 'Previous 7 days'
  return 'Older'
}

export function groupByDay(conversations: Conversation[], now: Date): DayGroup[] {
  return LABELS.map((label) => ({
    label,
    items: conversations.filter((c) => labelFor(new Date(c.updatedAt), now) === label),
  })).filter((group) => group.items.length > 0)
}
