import { OUTPUT_MODE_LABEL, showsModeBadge } from '../outputMode'
import type { OutputMode } from '../outputMode'

export default function ModeBadge({ mode }: { mode: OutputMode | undefined }) {
  if (!showsModeBadge(mode)) return null
  return (
    <div
      data-testid="mode-badge"
      className="w-fit mt-1 self-start text-[10px] leading-none px-1.5 py-[3px] rounded-full bg-white text-gray-500 border border-gray-300"
    >
      {OUTPUT_MODE_LABEL[mode]}
    </div>
  )
}
