import { describe, expect, it } from 'vitest'
import { ActivityTracker } from './activities'

describe('ActivityTracker', () => {
  it('ends a failed ui_block with the label "Couldn\'t build UI"', () => {
    const tracker = new ActivityTracker()
    tracker.start('b1', 'ui_block')
    expect(tracker.end('b1', 'error')).toMatchObject({
      status: 'error',
      label: "Couldn't build UI",
    })
  })

  it('ends a successful ui_block with the label "Built UI"', () => {
    const tracker = new ActivityTracker()
    tracker.start('b1', 'ui_block')
    expect(tracker.end('b1', 'done')).toMatchObject({ status: 'done', label: 'Built UI' })
  })

  it('keeps the done label for a failed tool without a failed label', () => {
    const tracker = new ActivityTracker()
    tracker.start('w1', 'web_search')
    expect(tracker.end('w1', 'error')).toMatchObject({
      status: 'error',
      label: 'Searched the web',
    })
  })
})
