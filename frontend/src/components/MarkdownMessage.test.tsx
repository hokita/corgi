import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import MarkdownMessage from './MarkdownMessage'

describe('MarkdownMessage', () => {
  it('renders plain text content', () => {
    render(<MarkdownMessage content="Hello world" />)
    expect(screen.getByText('Hello world')).toBeInTheDocument()
  })

  it('renders bold text as <strong>', () => {
    render(<MarkdownMessage content="**bold**" />)
    expect(screen.getByText('bold').tagName).toBe('STRONG')
  })

  it('renders inline code with rose styling', () => {
    render(<MarkdownMessage content="`inline`" />)
    const code = screen.getByText('inline')
    expect(code.tagName).toBe('CODE')
    expect(code.className).toContain('text-rose-600')
  })

  it('renders a code block in a dark pre', () => {
    render(<MarkdownMessage content={'```\nconsole.log("hi")\n```'} />)
    expect(screen.getByText('console.log("hi")')).toBeInTheDocument()
    const pre = document.querySelector('pre')
    expect(pre?.className).toContain('bg-gray-900')
  })

  it('renders an unordered list', () => {
    render(<MarkdownMessage content={'- apple\n- banana'} />)
    expect(screen.getByText('apple')).toBeInTheDocument()
    expect(screen.getByText('banana')).toBeInTheDocument()
  })
})

describe('raw HTML from model output is sanitized', () => {
  it('removes elements outside the allowlist', () => {
    const { container } = render(
      <MarkdownMessage
        content={
          'before <iframe srcdoc="<p>x</p>"></iframe> <script>void 0</script> <form><input type="text" /></form> after'
        }
      />
    )
    expect(container.querySelector('iframe, script, form, input[type=text]')).toBeNull()
    expect(container.textContent).toContain('before')
    expect(container.textContent).toContain('after')
  })

  it('removes style and class attributes from raw HTML', () => {
    const { container } = render(
      <MarkdownMessage content={'<div style="position: fixed" class="overlay">text</div>'} />
    )
    expect(container.querySelector('[style]')).toBeNull()
    expect(screen.getByText('text').getAttribute('class')).toBeNull()
  })

  it('removes event handler attributes', () => {
    const { container } = render(
      <MarkdownMessage content={'<img src="https://example.com/a.png" onerror="void 0" />'} />
    )
    const handlers = Array.from(container.querySelectorAll('*')).flatMap((el) =>
      el.getAttributeNames().filter((name) => name.startsWith('on'))
    )
    expect(handlers).toEqual([])
  })

  it('removes javascript: links', () => {
    const { container } = render(
      <MarkdownMessage content={'[md](javascript:void(0)) <a href="javascript:void(0)">raw</a>'} />
    )
    expect(container.querySelector('a[href^="javascript"]')).toBeNull()
  })
})

describe('still renders model Markdown', () => {
  it('renders headings', () => {
    render(<MarkdownMessage content={'# Title\n\n## Section'} />)
    expect(screen.getByText('Title').tagName).toBe('H1')
    expect(screen.getByText('Section').tagName).toBe('H2')
    expect(screen.getByText('Section').className).toContain('font-bold')
  })

  it('renders a GFM table with a line break in a cell', () => {
    const { container } = render(
      <MarkdownMessage content={'| a | b |\n| --- | --- |\n| one<br>two | three |'} />
    )
    expect(container.querySelector('table')).not.toBeNull()
    expect(container.querySelector('td br')).not.toBeNull()
  })

  it('renders a fenced code block with a language tag', () => {
    render(<MarkdownMessage content={'```ts\nconst x = 1\n```'} />)
    expect(screen.getByText('const x = 1')).toBeInTheDocument()
    expect(document.querySelector('pre')?.className).toContain('bg-gray-900')
  })

  it('renders links that open in a new tab', () => {
    render(<MarkdownMessage content={'[site](https://example.com)'} />)
    const link = screen.getByRole('link', { name: 'site' })
    expect(link.getAttribute('href')).toBe('https://example.com')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noreferrer')
  })

  it('renders details and kbd', () => {
    const { container } = render(
      <MarkdownMessage content={'<details><summary>s</summary>b</details>\n\nPress <kbd>K</kbd>'} />
    )
    expect(container.querySelector('details summary')).not.toBeNull()
    expect(screen.getByText('K').tagName).toBe('KBD')
  })
})

describe('malformed model output', () => {
  it('renders raw HTML containing two consecutive lone low surrogates without throwing', () => {
    expect(() => render(<MarkdownMessage content={'<div>\uDC00\uDC00</div>'} />)).not.toThrow()
  })
})

describe('MarkdownMessage with explicitLinksOnly', () => {
  it('leaves bare URLs as text and keeps explicit https links', () => {
    const { container } = render(
      <MarkdownMessage
        content="see https://bare.example.com/a, www.w.example, \[go\](https://e.example/a) and [Docs](https://docs.example.com/a)"
        externalLinks
        explicitLinksOnly
      />
    )
    expect(Array.from(container.querySelectorAll('a')).map((a) => a.getAttribute('href'))).toEqual([
      'https://docs.example.com/a',
    ])
    expect(container).toHaveTextContent(
      'see https://bare.example.com/a, www.w.example, [go](https://e.example/a) and Docs'
    )
  })
})
