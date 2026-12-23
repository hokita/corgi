import type { ActivityEnd, ActivityStart } from '../providers/AIProvider'
import { toolActivity } from '../tools/registry'

interface Running {
  tool: string
  startedAt: number
}

export class ActivityTracker {
  private readonly running = new Map<string, Running>()

  start(id: string, tool: string): ActivityStart | undefined {
    const labels = toolActivity(tool)
    if (!labels || this.running.has(id)) return undefined
    this.running.set(id, { tool, startedAt: Date.now() })
    return { type: 'activity', phase: 'start', id, tool, label: labels.running }
  }

  end(id: string, status: ActivityEnd['status']): ActivityEnd | undefined {
    const running = this.running.get(id)
    const labels = running && toolActivity(running.tool)
    if (!running || !labels) return undefined
    this.running.delete(id)
    return {
      type: 'activity',
      phase: 'end',
      id,
      tool: running.tool,
      label: status === 'error' ? (labels.failed ?? labels.done) : labels.done,
      status,
      durationMs: Date.now() - running.startedAt,
    }
  }

  endAll(status: ActivityEnd['status'] = 'done'): ActivityEnd[] {
    return [...this.running.keys()].flatMap((id) => this.end(id, status) ?? [])
  }
}
