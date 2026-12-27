import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')

function token(name: string): string {
  const match = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css)
  if (!match) throw new Error(`${name} is not defined in index.css`)
  return match[1]
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

describe('theme tokens', () => {
  it('accent passes 4.5:1 with white text', () => {
    expect(contrast(token('--color-accent'), '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })

  it('accent hover passes 4.5:1 with white text', () => {
    expect(contrast(token('--color-accent-hover'), '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })

  it('accent links pass 4.5:1 on the soft selection background', () => {
    expect(contrast(token('--color-accent'), token('--color-accent-soft'))).toBeGreaterThanOrEqual(
      4.5
    )
  })
})
