import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const FRONTEND_UI = resolve(__dirname, '../../../../frontend/src/ui')

describe('frontend copies for the OpenUI renderer', () => {
  it.each(['jsonSchema.ts', 'openui-library.schema.json'])(
    '%s is byte-identical to the backend file',
    (name) => {
      const backend = readFileSync(resolve(__dirname, name))
      const frontend = readFileSync(resolve(FRONTEND_UI, name))
      expect(frontend.equals(backend)).toBe(true)
    }
  )
})
