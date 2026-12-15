export const VIEW = { width: 320, height: 200, left: 44, right: 16, top: 8, bottom: 28 }

export const COLORS = ['#2563eb', '#d97706', '#059669', '#dc2626', '#7c3aed', '#0891b2']
export const DASHES = ['none', '6 3', '2 3', '8 3 2 3', '1 3', '10 4']
export type Shape = 'circle' | 'square' | 'triangle' | 'diamond' | 'cross' | 'star'

export const SHAPES: readonly Shape[] = ['circle', 'square', 'triangle', 'diamond', 'cross', 'star']
export const PATTERN_ANGLES = [0, 45, -45, 0, 90, 30]

export interface Plot {
  left: number
  right: number
  top: number
  bottom: number
  y: (value: number) => number
}

export function seriesFill(patternId: string, index: number): string {
  return index === 0 ? COLORS[0] : `url(#${patternId}-${index})`
}

export function markerPath(shape: Shape, x: number, y: number, r: number): string {
  switch (shape) {
    case 'circle':
      return `M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`
    case 'square':
      return `M${x - r},${y - r}h${2 * r}v${2 * r}h${-2 * r}z`
    case 'triangle':
      return `M${x},${y - r}L${x + r},${y + r}L${x - r},${y + r}z`
    case 'diamond':
      return `M${x},${y - r}L${x + r},${y}L${x},${y + r}L${x - r},${y}z`
    case 'cross':
      return `M${x - r},${y - r}L${x + r},${y + r}M${x + r},${y - r}L${x - r},${y + r}`
    case 'star':
      return `M${x},${y - r}L${x + r * 0.3},${y - r * 0.3}L${x + r},${y}L${x + r * 0.3},${y + r * 0.3}L${x},${y + r}L${x - r * 0.3},${y + r * 0.3}L${x - r},${y}L${x - r * 0.3},${y - r * 0.3}z`
  }
}

export function isOpenShape(shape: Shape): boolean {
  return shape === 'cross'
}
