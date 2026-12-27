import type { A2uiViewProps } from './context'
import { childOf, childrenOf } from './children'
import { A2uiChildren } from './Node'
import { weightStyle } from './weight'

const JUSTIFY: Record<string, string> = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'justify-end',
  spaceBetween: 'justify-between',
  spaceAround: 'justify-around',
  spaceEvenly: 'justify-evenly',
  stretch: 'justify-stretch',
}

const ALIGN: Record<string, string> = {
  start: 'items-start',
  center: 'items-center',
  end: 'items-end',
  stretch: 'items-stretch',
}

function choice(map: Record<string, string>, value: unknown, fallback: string): string {
  return typeof value === 'string' && value in map ? map[value] : fallback
}

export function RowView({ props, data, ancestors }: A2uiViewProps) {
  return (
    <div
      data-a2ui="Row"
      style={weightStyle(props)}
      className={`flex min-w-0 flex-row flex-wrap gap-2 ${choice(JUSTIFY, props.justify, 'justify-start')} ${choice(ALIGN, props.align, 'items-stretch')}`}
    >
      <A2uiChildren items={childrenOf(props.children, data)} ancestors={ancestors} />
    </div>
  )
}

export function ColumnView({ props, data, ancestors }: A2uiViewProps) {
  return (
    <div
      data-a2ui="Column"
      style={weightStyle(props)}
      className={`flex min-w-0 flex-col gap-2 ${choice(JUSTIFY, props.justify, 'justify-start')} ${choice(ALIGN, props.align, 'items-stretch')}`}
    >
      <A2uiChildren items={childrenOf(props.children, data)} ancestors={ancestors} />
    </div>
  )
}

export function ListView({ props, data, ancestors }: A2uiViewProps) {
  const horizontal = props.direction === 'horizontal'
  return (
    <div
      data-a2ui="List"
      role="list"
      style={weightStyle(props)}
      className={`flex min-w-0 gap-2 ${horizontal ? 'flex-row overflow-x-auto' : 'flex-col'} ${choice(ALIGN, props.align, 'items-stretch')}`}
    >
      <A2uiChildren
        items={childrenOf(props.children, data)}
        ancestors={ancestors}
        wrap={(node, key) => (
          <div key={key} role="listitem" className="min-w-0">
            {node}
          </div>
        )}
      />
    </div>
  )
}

export function CardView({ props, data, ancestors }: A2uiViewProps) {
  return (
    <div
      data-a2ui="Card"
      style={weightStyle(props)}
      className="min-w-0 rounded-container border border-gray-200 bg-white p-3 shadow-sm"
    >
      <A2uiChildren items={childOf(props.child, data)} ancestors={ancestors} />
    </div>
  )
}

export function DividerView({ props }: A2uiViewProps) {
  return props.axis === 'vertical' ? (
    <div
      data-a2ui="Divider"
      role="separator"
      aria-orientation="vertical"
      className="w-px self-stretch bg-gray-200"
    />
  ) : (
    <hr data-a2ui="Divider" className="w-full border-gray-200" />
  )
}
