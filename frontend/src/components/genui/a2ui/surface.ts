import { MessageProcessor } from '@a2ui/web_core/v1_0'
import type { ComponentApi, SurfaceModel } from '@a2ui/web_core/v1_0'
import { a2uiCatalog } from './catalog'

export type A2uiSurface = SurfaceModel<ComponentApi>

export function createA2uiSurface(messages: unknown): A2uiSurface | undefined {
  if (!Array.isArray(messages) || messages.length === 0) return undefined
  const processor = new MessageProcessor([a2uiCatalog()])
  try {
    processor.processMessages(messages)
  } catch {
    return undefined
  }
  const [surface] = processor.getSurfaces().values()
  if (!surface?.componentsModel.has('root')) return undefined
  return surface
}
