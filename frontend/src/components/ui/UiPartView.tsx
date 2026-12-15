import type { UiPart } from '../../types'
import { UI_COMPONENT_VERSION, validateChart, validateTable } from '../../ui/catalog'
import MarkdownMessage from '../MarkdownMessage'
import TableCard from './TableCard'
import ChartCard from './ChartCard'

const FALLBACK =
  'px-3.5 py-2.5 text-sm leading-relaxed break-words max-w-full bg-gray-200 text-gray-900 rounded-[18px_18px_18px_4px]'

export default function UiPartView({ part }: { part: UiPart }) {
  if (part.component === 'table' && part.version === UI_COMPONENT_VERSION) {
    const table = validateTable(part.props)
    if (table.ok) return <TableCard props={table.props} />
  }
  if (
    (part.component === 'bar_chart' || part.component === 'line_chart') &&
    part.version === UI_COMPONENT_VERSION
  ) {
    const chart = validateChart(part.props)
    const kind = part.component === 'bar_chart' ? 'bar' : 'line'
    if (chart.ok && chart.props.kind === kind) return <ChartCard props={chart.props} />
  }
  return (
    <div data-testid="ui-fallback" className={FALLBACK}>
      <MarkdownMessage content={part.fallbackText} />
    </div>
  )
}
