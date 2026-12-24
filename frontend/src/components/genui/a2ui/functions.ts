import { BASIC_FUNCTIONS } from '@a2ui/web_core/v1_0'
import type { FunctionImplementation } from '@a2ui/web_core/v1_0'

export function withoutRuntimeArgumentSchemas(
  functions: readonly FunctionImplementation[]
): FunctionImplementation[] {
  return functions.map((fn) => ({ ...fn }))
}

export const A2UI_FUNCTIONS = withoutRuntimeArgumentSchemas(BASIC_FUNCTIONS)
