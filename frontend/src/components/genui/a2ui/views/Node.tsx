import type { DataContext } from '@a2ui/web_core/v1_0'
import { MAX_A2UI_VIEW_DEPTH, useA2uiEnvironment } from './context'
import type { A2uiChild } from './children'
import { A2UI_VIEWS } from './registry'

interface Props {
  id: string
  data: DataContext
  ancestors: readonly string[]
}

export function A2uiNode({ id, data, ancestors }: Props) {
  const { surface } = useA2uiEnvironment()
  const component = surface.componentsModel.get(id)
  if (!component || ancestors.includes(id) || ancestors.length >= MAX_A2UI_VIEW_DEPTH) return null
  const View = A2UI_VIEWS[component.type]
  if (!View) return null
  return (
    <View
      id={id}
      type={component.type}
      props={component.properties}
      data={data}
      ancestors={[...ancestors, id]}
    />
  )
}

export function A2uiChildren({
  items,
  ancestors,
}: {
  items: A2uiChild[]
  ancestors: readonly string[]
}) {
  return (
    <>
      {items.map((child) => (
        <A2uiNode key={child.key} id={child.id} data={child.data} ancestors={ancestors} />
      ))}
    </>
  )
}
