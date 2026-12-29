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

function FlexView({
  name,
  direction,
  props,
  data,
  ancestors,
}: A2uiViewProps & { name: 'Row' | 'Column'; direction: string }) {
  return (
    <div
      data-a2ui={name}
      style={weightStyle(props)}
      className={`flex min-w-0 ${direction} gap-2 ${choice(JUSTIFY, props.justify, 'justify-start')} ${choice(ALIGN, props.align, 'items-stretch')}`}
    >
      <A2uiChildren items={childrenOf(props.children, data)} ancestors={ancestors} />
    </div>
  )
}

export function RowView(view: A2uiViewProps) {
  return <FlexView {...view} name="Row" direction="flex-row flex-wrap" />
}

export function ColumnView(view: A2uiViewProps) {
  return <FlexView {...view} name="Column" direction="flex-col" />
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
      className="min-w-0 rounded-container bg-gray-50 p-3"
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
