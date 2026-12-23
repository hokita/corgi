import type { UiComponent } from '../../providers/AIProvider'

export type DecodeErrorCode =
  | 'syntax'
  | 'too_large'
  | 'too_deep'
  | 'too_many'
  | 'unresolved'
  | 'unknown_component'
  | 'invalid'
  | 'binding_unsupported'
  | 'unsupported_message'
  | 'empty'
  | 'unclosed'

export type DecodedItem =
  | { component: UiComponent; args: unknown }
  | { component: 'openui'; args: { source: string } }

export type Decoded =
  | { ok: true; items: DecodedItem[] }
  | { ok: false; code: DecodeErrorCode; errors: string[] }

export interface OutputFormat {
  mode: 'openui' | 'a2ui'
  fence: string
  label: string
  prompt(components: UiComponent[]): string
  decode(source: string): Decoded
}
