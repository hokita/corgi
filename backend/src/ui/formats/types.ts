import type { BlockDelimiter } from '../../core/blockExtractor'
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
  | { component: 'a2ui'; args: { messages: unknown[] } }

export interface DecodeIssue {
  component?: string
  rule?: string
  path?: string
}

export type TextVersion = () => string

export type Decoded =
  | {
      ok: true
      items: DecodedItem[]
      componentFailures?: DecodeIssue[]
      textVersion?: TextVersion
    }
  | {
      ok: false
      code: DecodeErrorCode
      errors: string[]
      issues?: DecodeIssue[]
      textVersion?: TextVersion
    }

export const NO_TEXT_VERSION: TextVersion = () => ''

export interface OutputFormat {
  mode: 'openui' | 'a2ui'
  fence: BlockDelimiter
  label: string
  prompt(components: UiComponent[]): string
  decode(source: string): Decoded
  textVersions?: true
}
