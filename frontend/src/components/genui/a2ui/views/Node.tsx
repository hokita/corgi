import { useContext } from 'react'
import type { ReactNode } from 'react'
import type { DataContext } from '@a2ui/web_core/v1_0'
import { useA2uiEnvironment } from './context'
import type { A2uiChild } from './children'
import { A2uiBudgetContext, expandedSize, renderableComponent } from './budget'
import { A2UI_VIEWS } from './registry'

interface Props {
  id: string
  data: DataContext
  ancestors: readonly string[]
  budget: number
}

export function A2uiNode({ id, data, ancestors, budget }: Props) {
  const { surface } = useA2uiEnvironment()
  const component = renderableComponent(surface, id, ancestors)
  if (!component) return null
  const View = A2UI_VIEWS[component.type]
  return (
    <A2uiBudgetContext.Provider value={budget - 1}>
      <View
        id={id}
        type={component.type}
        props={component.properties}
        data={data}
        ancestors={[...ancestors, id]}
      />
    </A2uiBudgetContext.Provider>
  )
}

function TooLarge() {
  return (
    <p data-testid="a2ui-too-large" className="text-xs text-gray-500">
      Too large to show the rest.
    </p>
  )
}

export function A2uiChildren({
  items,
  ancestors,
  wrap = (node) => node,
}: {
  items: A2uiChild[]
  ancestors: readonly string[]
  wrap?: (node: ReactNode, key: string) => ReactNode
}) {
  const { surface } = useA2uiEnvironment()
  const budget = useContext(A2uiBudgetContext)
  const shown = []
  let left = budget
  let cutInside = false
  for (const child of items) {
    if (left <= 0) {
      if (!cutInside) shown.push(<TooLarge key="a2ui-too-large" />)
      break
    }
    const size = expandedSize(surface, child, ancestors, left)
    shown.push(
      wrap(
        <A2uiNode
          key={child.key}
          id={child.id}
          data={child.data}
          ancestors={ancestors}
          budget={left}
        />,
        child.key
      )
    )
    cutInside = size > left
    left -= Math.min(size, left)
  }
  return <>{shown}</>
}
