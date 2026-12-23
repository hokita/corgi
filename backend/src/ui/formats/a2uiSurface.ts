import { MAX_REPORTED_ERRORS, MAX_UI_PROPS_BYTES } from '../catalog'
import { corgiValidateA2uiSurface } from './a2ui/corgiValidator'
import { a2uiLinkErrors } from './a2ui/linkPolicy'
import type { A2uiSurfaceResult } from './a2ui/surfaceMessages'

export {
  MAX_A2UI_SURFACE_COMPONENTS,
  MAX_A2UI_SURFACE_DEPTH,
  MAX_A2UI_SURFACE_EXPANDED,
} from './a2ui/corgiValidator'

export function validateA2uiSurface(messages: unknown[]): A2uiSurfaceResult {
  if (Buffer.byteLength(JSON.stringify(messages)) > MAX_UI_PROPS_BYTES) {
    return {
      ok: false,
      code: 'too_large',
      errors: [`The surface is larger than ${MAX_UI_PROPS_BYTES} bytes.`],
    }
  }
  const structure = corgiValidateA2uiSurface(messages)
  if (!structure.ok) return structure
  const links = a2uiLinkErrors(messages)
  if (links.length > 0) {
    return { ok: false, code: 'invalid', errors: links.slice(0, MAX_REPORTED_ERRORS) }
  }
  return { ok: true, messages }
}
