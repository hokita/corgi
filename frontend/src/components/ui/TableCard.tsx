import { useState } from 'react'
import { columnAlign, formatCell } from '@shared-ui/catalog'
import type { TableProps } from '@shared-ui/catalog'
import './tableCells.css'

const PREVIEW_ROWS = 20

export default function TableCard({ props }: { props: TableProps }) {
  const [showAll, setShowAll] = useState(false)
  const rows = showAll ? props.rows : props.rows.slice(0, PREVIEW_ROWS)
  const hidden = props.rows.length - rows.length
  const name = [props.title, props.caption].filter(Boolean).join('. ')
  const align = props.columns.map((_, i) =>
    columnAlign(props, i) === 'right' ? 'text-right tabular-nums' : 'text-left'
  )
  return (
    <div
      data-testid="table-card"
      className="w-full max-w-full rounded-container border border-gray-200 bg-white overflow-hidden"
    >
      {props.title && (
        <div aria-hidden="true" className="px-3 pt-2.5 pb-1.5 text-sm font-semibold text-gray-900">
          {props.title}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs text-gray-900">
          {name && <caption className="sr-only">{name}</caption>}
          <thead>
            <tr>
              {props.columns.map((column, i) => (
                <th
                  key={i}
                  scope="col"
                  className={`${align[i]} ${i === 0 ? 'sticky left-0 z-10' : ''} corgi-table-head bg-gray-50 py-1.5 font-medium text-gray-600 border-y border-gray-200`}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {row.cells.map((value, i) => (
                  <td
                    key={i}
                    className={`${align[i]} ${i === 0 ? 'sticky left-0 bg-white' : ''} corgi-table-cell py-1.5 border-b border-gray-100`}
                  >
                    {formatCell(value, props.columns[i].format)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="w-full px-3 py-2 text-xs font-medium text-accent hover:bg-gray-50"
        >
          {`Show all ${props.rows.length} rows`}
        </button>
      )}
      {props.caption && (
        <div aria-hidden="true" className="px-3 py-2 text-xs text-gray-500">
          {props.caption}
        </div>
      )}
    </div>
  )
}
