import { describe, it, expect } from 'vitest'
import { sanitizeSearchSuggestions } from './searchSuggestions'

const GOOGLE_LIKE =
  '<style>.container{align-items:center;border-radius:8px;display:flex;font-family:Google Sans,Roboto,sans-serif}' +
  '.chip{display:inline-block;border:solid 1px;border-radius:16px;padding:5px 16px}' +
  '@media (prefers-color-scheme: dark){.container{background-color:#1f1f1f}}</style>' +
  '<div class="container"><div class="headline">' +
  '<svg class="logo-light" width="18" height="18" viewBox="9 9 35 35" fill="none" xmlns="http://www.w3.org/2000/svg">' +
  '<path fill-rule="evenodd" clip-rule="evenodd" d="M42.8622 27.0064C42.8622 25.7839 42.7525 24.6084 42.5487 23.4799H26.3109V30.1568" fill="#4285F4"></path>' +
  '</svg></div>' +
  '<div class="carousel"><a class="chip" href="https://www.google.com/search?q=tokyo+rent&amp;client=app-vertex-grounding">tokyo rent</a></div></div>'

function serialize(fragment: DocumentFragment): string {
  const holder = document.createElement('div')
  holder.appendChild(fragment)
  return holder.innerHTML
}

describe('sanitizeSearchSuggestions', () => {
  it('keeps Google-style markup, styles and svg unchanged apart from opening links in a new tab', () => {
    const html = serialize(sanitizeSearchSuggestions(GOOGLE_LIKE))
    expect(html).toBe(
      GOOGLE_LIKE.replace(
        '">tokyo rent</a>',
        '" target="_blank" rel="noopener noreferrer">tokyo rent</a>'
      )
    )
  })

  it('opens every link in a new tab without a referrer or opener', () => {
    const link = sanitizeSearchSuggestions(GOOGLE_LIKE).querySelector('a')
    expect(link?.getAttribute('href')).toBe(
      'https://www.google.com/search?q=tokyo+rent&client=app-vertex-grounding'
    )
    expect(link?.getAttribute('target')).toBe('_blank')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('removes script, frame, embed, form and svg script-capable elements', () => {
    const fragment = sanitizeSearchSuggestions(
      '<div>ok<script>alert(1)</script><iframe src="https://evil.example"></iframe><object data="x"></object>' +
        '<embed src="x"><form action="https://evil.example"><input name="q"><button>go</button></form>' +
        '<link rel="stylesheet" href="https://evil.example/a.css"><meta http-equiv="refresh" content="0"><base href="https://evil.example/">' +
        '<svg><foreignObject><div>x</div></foreignObject><animate attributeName="href" to="javascript:alert(1)"></animate>' +
        '<set attributeName="href" to="javascript:alert(1)"></set><script>alert(2)</script></svg></div>'
    )
    expect(serialize(fragment)).toBe('<div>ok<svg></svg></div>')
  })

  it('removes inline event handlers', () => {
    const fragment = sanitizeSearchSuggestions(
      '<div onclick="alert(1)" class="c"><img src="https://www.gstatic.com/x.png" onerror="alert(2)"><svg onload="alert(3)"></svg></div>'
    )
    expect(serialize(fragment)).toBe(
      '<div class="c"><img src="https://www.gstatic.com/x.png"><svg></svg></div>'
    )
  })

  it('drops links and sources that are not http(s)', () => {
    const fragment = sanitizeSearchSuggestions(
      '<a href="javascript:alert(1)">a</a><a href=" JavaScript:alert(1)">b</a><a href="data:text/html,x">c</a>' +
        '<img src="javascript:alert(1)"><svg><a xlink:href="javascript:alert(1)">d</a></svg>'
    )
    expect(fragment.querySelectorAll('[href], [src], [*|href]')).toHaveLength(0)
  })
})
