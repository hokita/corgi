import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { fillNulls, optionalNullables } from './jsonSchema'
import { tableProps } from '../catalog'

describe('fillNulls', () => {
  const schema = z.toJSONSchema(tableProps) as Record<string, unknown>

  it('sets omitted nullable keys to null, recursively in arrays', () => {
    expect(
      fillNulls(schema, { columns: [{ label: 'City' }], rows: [{ cells: ['Tokyo'] }] })
    ).toEqual({
      title: null,
      columns: [{ label: 'City', align: null, format: null }],
      rows: [{ cells: ['Tokyo'] }],
      caption: null,
    })
  })

  it('keeps given values and leaves required keys missing', () => {
    expect(fillNulls(schema, { title: 'T' })).toEqual({ title: 'T', caption: null })
  })
})

describe('optionalNullables', () => {
  it('drops nullable keys from required, recursively, and the $schema key', () => {
    const relaxed = optionalNullables(z.toJSONSchema(tableProps) as Record<string, unknown>)
    expect(relaxed).not.toHaveProperty('$schema')
    expect(relaxed.required).toEqual(['columns', 'rows'])
    const columns = (relaxed.properties as Record<string, Record<string, unknown>>).columns
    expect((columns.items as Record<string, unknown>).required).toEqual(['label'])
  })
})
