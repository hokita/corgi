import { useMemo, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { DataContext } from '@a2ui/web_core/v1_0'
import type { UiAction } from '@shared-ui/actions'
import { UI_COMPONENT_VERSION } from '@shared-ui/catalog'
import { createA2uiSurface } from './surface'
import type { A2uiSurface } from './surface'
import { A2uiViewContext } from './views/context'
import { A2uiChildren } from './views/Node'
import { A2UI_CONTROLS } from './views/registry'

interface Props {
  messages: unknown
  version: number
  interactive: boolean
  answered: boolean
  onAction(action: UiAction): void
  fallback: ReactNode
}

function useDataVersion(surface: A2uiSurface | undefined): number {
  return useSyncExternalStore(
    (notify) => {
      if (!surface) return () => {}
      const subscription = surface.dataModel.subscribe('/', () => {
        dataVersions.set(surface, (dataVersions.get(surface) ?? 0) + 1)
        notify()
      })
      return () => subscription.unsubscribe()
    },
    () => (surface ? (dataVersions.get(surface) ?? 0) : 0)
  )
}

const dataVersions = new WeakMap<A2uiSurface, number>()

function hasControls(surface: A2uiSurface): boolean {
  return [...surface.componentsModel.getAll().values()].some((component) =>
    A2UI_CONTROLS.has(component.type)
  )
}

export default function A2uiSurfaceView({
  messages,
  version,
  interactive,
  answered,
  onAction,
  fallback,
}: Props) {
  const surface = useMemo(
    () => (version === UI_COMPONENT_VERSION ? createA2uiSurface(messages) : undefined),
    [messages, version]
  )
  useDataVersion(surface)
  const environment = useMemo(
    () => (surface ? { surface, interactive, onAction } : null),
    [surface, interactive, onAction]
  )
  if (!surface || !environment) return fallback
  return (
    <>
      <div
        data-testid="a2ui-surface"
        className="corgi-a2ui w-full min-w-0 max-w-full rounded-container border border-gray-200 bg-white px-3 py-2"
      >
        <A2uiViewContext.Provider value={environment}>
          <A2uiChildren
            items={[{ key: 'root', id: 'root', data: new DataContext(surface, '/') }]}
            ancestors={[]}
          />
        </A2uiViewContext.Provider>
      </div>
      {answered && hasControls(surface) && (
        <p data-testid="genui-answered" className="px-1 pt-1 text-xs text-gray-500">
          Answered
        </p>
      )}
    </>
  )
}
