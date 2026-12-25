import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import DiagramFrame from './DiagramFrame'

describe('DiagramFrame list view', () => {
  it('shows outline text with bare URLs as plain text, never as links or images', () => {
    render(
      <DiagramFrame
        testId="diagram"
        title="Flow"
        caption={null}
        outline={
          '1. see https://bare.example.com/a and www.example.com\n2. \\!\\[x\\](https://e.example/p.png)'
        }
        mermaid="graph TD"
      >
        {null}
      </DiagramFrame>
    )
    const list = screen.getByTestId('diagram-list')
    expect(list.querySelector('a')).toBeNull()
    expect(list.querySelector('img')).toBeNull()
    expect(list).toHaveTextContent('see https://bare.example.com/a and www.example.com')
    expect(list).toHaveTextContent('![x](https://e.example/p.png)')
  })
})
