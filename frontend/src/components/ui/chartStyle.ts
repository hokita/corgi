export const TICK_FONT_PX = 12
export const TICK_CHAR_PX = 7
export const FALLBACK_WIDTH = 320
const HEIGHT_RATIO = 0.45
const MIN_HEIGHT = 200
const MAX_HEIGHT = 320
const PLOT_RIGHT_GAP = 16
const PLOT_TOP = 10
const X_AXIS_SPACE = 28
const Y_LABEL_GAP = 6

export interface Frame {
  width: number
  height: number
  left: number
  right: number
  top: number
  bottom: number
}

export function chartFrame(width: number, yLabels: string[]): Frame {
  const longest = Math.max(0, ...yLabels.map((label) => label.length))
  const height = Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, width * HEIGHT_RATIO)))
  return {
    width,
    height,
    left: longest * TICK_CHAR_PX + Y_LABEL_GAP,
    right: width - PLOT_RIGHT_GAP,
    top: PLOT_TOP,
    bottom: height - X_AXIS_SPACE,
  }
}

export const COLORS = ['#0068d6', '#52525b', '#059669', '#dc2626', '#7c3aed', '#0891b2']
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
