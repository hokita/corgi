import { useState } from 'react'
import type { ReactNode } from 'react'
import type { ComponentRenderProps } from '@openuidev/react-lang'
import {
  IconButton,
  ScrollableTable,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@openuidev/react-ui'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faChevronLeft, faChevronRight } from '@fortawesome/free-solid-svg-icons'
import { z } from 'zod'
import { columnAlign, formatCell } from '@shared-ui/catalog'
import type { Cell, TableProps } from '@shared-ui/catalog'

const PAGE_SIZE = 10

interface Column {
  label: string
  data: unknown[]
  type: unknown
}

const colNode = z.object({
  props: z.object({
    label: z.unknown().optional(),
    data: z.unknown().optional(),
    type: z.unknown().optional(),
  }),
})

function columnOf(node: unknown): Column | null {
  const parsed = colNode.safeParse(node)
  if (!parsed.success) return null
  const { label, data, type } = parsed.data.props
  return {
    label: typeof label === 'string' ? label : '',
    data: Array.isArray(data) ? data : data == null ? [] : [data],
    type,
  }
}

function asCell(value: unknown): Cell {
  if (typeof value === 'string' || typeof value === 'number') return value
  if (value == null) return null
  return String(value)
}

function asTable(columns: Column[], rowCount: number): TableProps {
  return {
    title: null,
    caption: null,
    columns: columns.map(({ label, type }) => ({
      label,
      align: null,
      format: type === 'number' ? 'number' : null,
    })),
    rows: Array.from({ length: rowCount }, (_, r) => ({
      cells: columns.map((column) => asCell(column.data[r])),
    })),
  }
}

function Pager({
  page,
  pages,
  onPage,
}: {
  page: number
  pages: number
  onPage: (page: number) => void
}) {
  return (
    <div className="flex items-center justify-end gap-2 pt-2">
      <IconButton
        aria-label="Previous page"
        size="small"
        variant="secondary"
        icon={<FontAwesomeIcon icon={faChevronLeft} />}
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
      />
      <span className="text-xs text-gray-500">{`${page + 1} / ${pages}`}</span>
      <IconButton
        aria-label="Next page"
        size="small"
        variant="secondary"
        icon={<FontAwesomeIcon icon={faChevronRight} />}
        disabled={page >= pages - 1}
        onClick={() => onPage(page + 1)}
      />
    </div>
  )
}

function Grid({
  columns,
  first,
  count,
  renderNode,
}: {
  columns: Column[]
  first: number
  count: number
  renderNode: (value: unknown) => ReactNode
}) {
  const table = asTable(columns, Math.max(...columns.map((column) => column.data.length)))
  const align = columns.map((_, i) => (columnAlign(table, i) === 'right' ? 'right' : undefined))
  const cellAt = (row: number, c: number): ReactNode => {
    const value = columns[c].data[row]
    return typeof value === 'object' && value !== null
      ? renderNode(value)
      : formatCell(asCell(value), table.columns[c].format)
  }
  const rows = Array.from({ length: count }, (_, r) => first + r)
  return (
    <ScrollableTable>
      <TableHeader>
        <TableRow>
          {columns.map((column, c) => (
            <TableHead key={c} align={align[c]}>
              {column.label}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row}>
            {columns.map((_, c) => (
              <TableCell key={c} align={align[c]}>
                {cellAt(row, c)}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </ScrollableTable>
  )
}

export function TableView({ props, renderNode }: ComponentRenderProps<Record<string, unknown>>) {
  const [page, setPage] = useState(0)
  const nodes = Array.isArray(props.columns) ? props.columns : []
  const columns = nodes.map(columnOf).filter((column) => column !== null)
  if (columns.length === 0) return null
  const rowCount = Math.max(...columns.map((column) => column.data.length))
  const pages = Math.ceil(rowCount / PAGE_SIZE)
  const shown = Math.min(page, Math.max(0, pages - 1))
  const first = shown * PAGE_SIZE
  return (
    <div>
      <Grid
        columns={columns}
        first={first}
        count={Math.min(PAGE_SIZE, rowCount - first)}
        renderNode={renderNode}
      />
      {pages > 1 && <Pager page={shown} pages={pages} onPage={setPage} />}
    </div>
  )
}
