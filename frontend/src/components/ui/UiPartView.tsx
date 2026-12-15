import type { UiPart } from '../../types'
import { UI_COMPONENT_VERSION, validateChart, validateTable } from '../../ui/catalog'
import MarkdownMessage from '../MarkdownMessage'
import TableCard from './TableCard'
import ChartCard from './ChartCard'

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
    <div data-testid="ui-fallback" className="max-w-full">
      <MarkdownMessage content={part.fallbackText} />
    </div>
  )
}
