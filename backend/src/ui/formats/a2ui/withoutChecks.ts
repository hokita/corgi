import type { JsonSchema } from '../../shared/jsonSchema'

export const A2UI_CHECK_FUNCTIONS = ['required', 'regex', 'length', 'numeric', 'email'] as const

const CHECKABLE_REF = 'common_types.json#/$defs/Checkable'
const CHECKS_RULE_START = '7. Logic and validation:'
const CHECKS_HEADING =
  'Use these exact positional signatures to instantiate check rules or logic functions:'
const FUNCTIONS_HEADING = 'Use these exact positional signatures to call logic functions:'

export function withoutCheckable(name: string, component: JsonSchema): JsonSchema {
  const parts = component.allOf as JsonSchema[] | undefined
  if (!parts) return component
  const rest = parts.filter((part) => part.$ref !== CHECKABLE_REF)
  if (rest.length !== 1) throw new Error(`${name}: expected one schema besides Checkable`)
  return { ...rest[0], type: 'object' }
}

export function withoutCheckFunctions(
  functions: Record<string, JsonSchema>
): Record<string, JsonSchema> {
  const checks: readonly string[] = A2UI_CHECK_FUNCTIONS
  return Object.fromEntries(Object.entries(functions).filter(([name]) => !checks.includes(name)))
}

function replaceOnce(text: string, target: string, replacement: string): string {
  const at = text.indexOf(target)
  if (at === -1 || text.indexOf(target, at + 1) !== -1) {
    throw new Error(`The A2UI SDK prompt no longer has exactly one "${target}"`)
  }
  return text.slice(0, at) + replacement + text.slice(at + target.length)
}

function withoutChecksRule(snippet: string): string {
  const start = snippet.indexOf(CHECKS_RULE_START)
  const end = snippet.indexOf('\n\n8. ', start)
  if (start === -1 || end === -1) {
    throw new Error('The A2UI SDK prompt no longer has grammar rule 7 before rule 8')
  }
  return snippet.slice(0, start) + snippet.slice(end + 2)
}

export function promptWithoutChecks(snippet: string): string {
  return replaceOnce(withoutChecksRule(snippet), CHECKS_HEADING, FUNCTIONS_HEADING)
}
