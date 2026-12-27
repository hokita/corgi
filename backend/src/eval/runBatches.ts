import { quotaStop } from './evalTurn'
import type { EvalRecord } from './summarize'

interface BatchOutcome {
  records: EvalRecord[]
  stoppedBy?: EvalRecord
}

export async function runBatches(
  batches: Array<() => Promise<EvalRecord[]>>,
  onBatch: (records: EvalRecord[]) => void
): Promise<BatchOutcome> {
  const records: EvalRecord[] = []
  for (const batch of batches) {
    const done = await batch()
    onBatch(done)
    records.push(...done)
    const stoppedBy = quotaStop(done)
    if (stoppedBy) return { records, stoppedBy }
  }
  return { records }
}
