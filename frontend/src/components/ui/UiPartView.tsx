import type { UiPart } from '../../types'
import {
  UI_COMPONENT_VERSION,
  validateChart,
  validateDiagram,
  validateTable,
} from '../../ui/catalog'
import MarkdownMessage from '../MarkdownMessage'
import TableCard from './TableCard'
import ChartCard from './ChartCard'
import DiagramCard from './DiagramCard'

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
  if (
    (part.component === 'flowchart' || part.component === 'state_diagram') &&
    part.version === UI_COMPONENT_VERSION
  ) {
    const diagram = validateDiagram(part.props)
    const kind = part.component === 'flowchart' ? 'flowchart' : 'state'
    if (diagram.ok && diagram.props.kind === kind) return <DiagramCard props={diagram.props} />
  }
  return (
    <div data-testid="ui-fallback" className="max-w-full">
      <MarkdownMessage content={part.fallbackText} />
    </div>
  )
}
