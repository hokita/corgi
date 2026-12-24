import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import OpenUiProgram from './OpenUiProgram'

const SHEETS = [
  'node_modules/@openuidev/react-ui/dist/components/index.css',
  'src/components/genui/openui/theme.css',
  'src/components/ui/tableCells.css',
]

const CORGI_FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"

const PROGRAM = [
  'root = Card([header, tabs, list, pie])',
  'header = CardHeader("iPhone 17 vs. Pixel 10", "Camera & Battery")',
  'tabs = Tabs([TabItem("cam", "Camera", [table])])',
  'table = Table([Col("Feature", ["Main sensor"]), Col("iPhone 17", ["48 MP Fusion (f/1.6) with a long description that does not fit"])])',
  'list = ListBlock([ListItem("Yoshida Japanese Cashmere Knit Gloves", "¥8,470", "View on Rakuten", @OpenUrl("https://item.rakuten.co.jp/a"))])',
  'pie = PieChart(["Rent", "Food"], [98000, 52000], "donut")',
].join('\n')

function show(source = PROGRAM) {
  render(
    <OpenUiProgram
      source={source}
      version={1}
      interactive
      answered={false}
      onAction={() => undefined}
      fallback={<p>fallback</p>}
    />
  )
  return screen.getByTestId('openui-program')
}

beforeAll(() => {
  for (const path of SHEETS) {
    const style = document.createElement('style')
    style.textContent = readFileSync(path, 'utf8')
    document.head.appendChild(style)
  }
})

describe('OpenUI theme mapped to corgi', () => {
  it("uses corgi's font and type scale: 14px body like the chat Markdown, smaller headings", () => {
    const root = getComputedStyle(show())
    expect(root.getPropertyValue('--openui-text-body-default').trim()).toBe(
      `400 14px/1.625 ${CORGI_FONT}`
    )
    expect(root.getPropertyValue('--openui-text-body-sm').trim()).toBe(`400 12px/1.5 ${CORGI_FONT}`)
    expect(root.getPropertyValue('--openui-text-label-default').trim()).toBe(
      `400 14px/1.25 ${CORGI_FONT}`
    )
    expect(root.getPropertyValue('--openui-text-heading-md').trim()).toBe(
      `600 16px/1.25 ${CORGI_FONT}`
    )
    expect(root.getPropertyValue('--openui-text-heading-sm').trim()).toBe(
      `600 15px/1.25 ${CORGI_FONT}`
    )
  })

  it('lets font-weight decide boldness, so Markdown bold stays bold in the variable system font', () => {
    const root = getComputedStyle(show())
    expect(root.getPropertyValue('--openui-font-variation-regular').trim()).toBe('normal')
    expect(root.getPropertyValue('--openui-font-variation-medium').trim()).toBe('normal')
  })

  it("uses corgi's colours, and stays light when the device prefers dark", () => {
    const root = getComputedStyle(show())
    expect(root.getPropertyValue('--openui-text-neutral-primary').trim()).toBe('#111827')
    expect(root.getPropertyValue('--openui-text-neutral-secondary').trim()).toBe('#6b7280')
    expect(root.getPropertyValue('--openui-border-default').trim()).toBe('#e5e7eb')
    expect(root.getPropertyValue('--openui-text-brand').trim()).toBe('#2563eb')
    expect(root.getPropertyValue('--openui-interactive-accent-default').trim()).toBe('#0084ff')
    expect(root.getPropertyValue('--openui-foreground').trim()).toBe('#ffffff')
    expect(root.getPropertyValue('color-scheme').trim()).toBe('light')
  })

  it('wraps table cells and shows the horizontal scrollbar, so a table inside Tabs is not clipped', async () => {
    const program = show()
    const cell = await screen.findByText(/48 MP Fusion/)
    expect(program.querySelector('.openui-tabs')).toContainElement(cell)
    expect(getComputedStyle(cell.closest('td')!).whiteSpace).toBe('normal')
    const scroller = cell.closest('.openui-scrollable-table-scroll-container')!
    expect(getComputedStyle(scroller).getPropertyValue('scrollbar-width')).toBe('thin')
  })

  it('lets a three-column table fit a phone card: narrow minimum columns, wrapping headers and long words', async () => {
    show()
    const cell = (await screen.findByText(/48 MP Fusion/)).closest('td')!
    const head = screen.getByText('Feature').closest('th')!
    expect(getComputedStyle(cell).minWidth).toBe('4rem')
    expect(getComputedStyle(cell).overflowWrap).toBe('anywhere')
    expect(getComputedStyle(head).whiteSpace).toBe('normal')
    for (const el of [cell, head]) {
      expect(getComputedStyle(el).padding).toBe('var(--openui-space-m) 6px')
    }
  })

  it('takes its table cell rules from the sheet shared with corgi tables, not its own copy', () => {
    const theme = readFileSync('src/components/genui/openui/theme.css', 'utf8')
    const shared = readFileSync('src/components/ui/tableCells.css', 'utf8')
    expect(theme).not.toMatch(/openui-table-(cell|head)\b/)
    expect(shared).toMatch(/\.corgi-table-cell,\s*\.corgi-openui \.openui-table-cell\s*\{/)
    expect(shared).toMatch(/\.corgi-table-head,\s*\.corgi-openui \.openui-table-head\s*\{/)
  })

  it('puts a list item action under its title instead of squeezing the title', async () => {
    show()
    const title = await screen.findByText('Yoshida Japanese Cashmere Knit Gloves')
    const wrapper = title.closest('.openui-list-item-content-wrapper')!
    expect(getComputedStyle(wrapper).flexDirection).toBe('column')
    expect(getComputedStyle(title.closest('.openui-list-item')!).gap).toBe('8px')
  })

  it('draws a donut PieChart as solid slices, without the pale track', async () => {
    const program = show()
    await screen.findByText('Yoshida Japanese Cashmere Knit Gloves')
    const slices = program.querySelectorAll('svg[aria-label="Pie chart"] path[fill="#2196F3"]')
    expect(slices.length).toBeGreaterThan(0)
    expect(program.querySelectorAll('.openui-pie-chart-track')).toHaveLength(0)
  })
})
