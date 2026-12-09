/**
 * @vitest-environment jsdom
 *
 * Enlargeable: a picture a reader can open larger. Offered only when that helps, nothing in the
 * prerender, and what opens is an `<img>`.
 *
 * The numbers are measured: the diagram in the public docs is 1550 × 419, shown 688 wide on a desktop
 * and 342 on a phone.
 */
import React from 'react'
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { render, cleanup, fireEvent, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Enlargeable } from '../src/styled/Enlargeable/index.jsx'
import { EnlargeableImage } from '../src/styled/Enlargeable/image.jsx'
import { enlargedWidth } from '../src/styled/Enlargeable/size.js'
import { Render } from '../src/styled/Render/index.jsx'

describe('how wide a picture opens', () => {
  const desktop = { availableWidth: 1248, availableHeight: 768 }
  const phone = { availableWidth: 358, availableHeight: 768 }
  const diagram = { naturalWidth: 1550, naturalHeight: 419 }

  it('fits the window, when that shows it larger', () => {
    expect(enlargedWidth({ ...diagram, shownWidth: 688, ...desktop })).toBe(1248)
    expect(enlargedWidth({ naturalWidth: 5000, naturalHeight: 3000, shownWidth: 688, ...desktop })).toBe(1248)
  })

  it('takes the height into account', () => {
    expect(enlargedWidth({ naturalWidth: 1600, naturalHeight: 1600, shownWidth: 500, ...desktop })).toBe(768)
  })

  it('never goes past its own size', () => {
    expect(enlargedWidth({ naturalWidth: 1000, naturalHeight: 500, shownWidth: 688, ...desktop })).toBe(1000)
  })

  it('stops at minScale for a picture with words in it, and the reader scrolls', () => {
    expect(enlargedWidth({ ...diagram, shownWidth: 342, ...phone, minScale: 0.75 })).toBe(1163)
    // A very wide one on a desktop: fitting would leave its labels at 4px.
    expect(enlargedWidth({ naturalWidth: 5000, naturalHeight: 400, shownWidth: 688, ...desktop, minScale: 0.75 })).toBe(3750)
  })

  it('opens at its own size when fitting the window shows nothing new, as on a phone', () => {
    expect(enlargedWidth({ ...diagram, shownWidth: 342, ...phone })).toBe(1550)
  })

  it.each([
    ['at its own size', { naturalWidth: 688, naturalHeight: 400, shownWidth: 688, ...desktop }],
    ['nearly its own size', { naturalWidth: 800, naturalHeight: 400, shownWidth: 688, ...desktop }],
    ['not loaded yet', { naturalWidth: 0, naturalHeight: 0, shownWidth: 688, ...desktop }],
    ['with no box', { naturalWidth: 1600, naturalHeight: 900, shownWidth: 0, ...desktop }],
  ])('offers nothing for a picture %s', (_, sizes) => {
    expect(enlargedWidth(sizes)).toBeNull()
  })
})

describe('in the prerender', () => {
  it('is the picture and nothing else', () => {
    const html = renderToStaticMarkup(<Enlargeable><img src="/a.png" alt="A" loading="lazy" /></Enlargeable>)
    expect(html).toBe('<div data-enlargeable="" style="position:relative"><img src="/a.png" alt="A" loading="lazy"/></div>')
  })
})

describe('in a page body', () => {
  const content = {
    sequence: [
      { type: 'image', attrs: { src: '/a.png', alt: 'A', caption: 'The caption', author: 'Ada', width: 1600, height: 900 } },
    ],
  }

  it('is opt-in: the default draws no box around a picture', () => {
    const html = renderToStaticMarkup(<Render content={content} />)
    expect(html).not.toContain('data-enlargeable')
  })

  it('keeps the figure, the size, the caption and its credit', () => {
    const plain = renderToStaticMarkup(<Render content={content} />)
    const html = renderToStaticMarkup(<Render content={content} components={{ image: EnlargeableImage }} />)
    expect(html.replace('<div data-enlargeable="" style="position:relative">', '').replace('</div><figcaption>', '<figcaption>')).toBe(plain)
  })

  it('leaves an icon as an icon', () => {
    const icon = { sequence: [{ type: 'image', attrs: { role: 'icon', library: 'lu', name: 'house' } }] }
    const html = renderToStaticMarkup(<Render content={icon} components={{ image: EnlargeableImage }} />)
    expect(html).not.toContain('data-enlargeable')
  })
})

describe('in the browser', () => {
  const props = ['naturalWidth', 'naturalHeight']
  let rect

  beforeEach(() => {
    for (const name of props) {
      Object.defineProperty(HTMLImageElement.prototype, name, { configurable: true, get() { return Number(this.dataset[name]) || 0 } })
    }
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
      return { top: 100, bottom: 286, left: 300, right: 988, width: 688, height: 186 }
    })
  })

  afterEach(() => {
    cleanup()
    rect.mockRestore()
    for (const name of props) delete HTMLImageElement.prototype[name]
    document.body.style.overflow = ''
  })

  const picture = (natural = [1550, 419], extra = {}) => (
    <img src="data:image/svg+xml,x" alt="The diagram" data-natural-width={natural[0]} data-natural-height={natural[1]} {...extra} />
  )

  it('offers it when opening shows it larger', () => {
    render(<Enlargeable>{picture()}</Enlargeable>)
    expect(screen.getByRole('button', { name: 'The diagram' })).toBeTruthy()
  })

  it('shows the zoom cursor on the picture, and not on the space round it that opens nothing', () => {
    const { container } = render(<Enlargeable className="p-4">{picture()}</Enlargeable>)
    expect(container.querySelector('img').style.cursor).toBe('zoom-in')
    expect(container.querySelector('[data-enlargeable]').style.cursor).toBe('')
  })

  it('measures again when a lazy picture arrives', () => {
    const { container } = render(<Enlargeable>{picture([0, 0])}</Enlargeable>)
    expect(screen.queryByRole('button')).toBeNull()
    const img = container.querySelector('img')
    img.dataset.naturalWidth = '1550'
    img.dataset.naturalHeight = '419'
    fireEvent.load(img)
    expect(screen.getByRole('button', { name: 'The diagram' })).toBeTruthy()
  })

  it.each([
    ['at about its own size', () => <Enlargeable>{picture([700, 300])}</Enlargeable>],
    ['in a link, which keeps its click', () => <a href="#x"><Enlargeable>{picture()}</Enlargeable></a>],
    ['hidden from readers', () => <Enlargeable>{picture(undefined, { 'aria-hidden': 'true' })}</Enlargeable>],
    ['when turned off', () => <Enlargeable disabled>{picture()}</Enlargeable>],
  ])('offers nothing for a picture %s', (_, ui) => {
    const { container } = render(ui())
    expect(screen.queryByRole('button')).toBeNull()
    expect(container.querySelector('img').style.cursor).toBe('')
    fireEvent.click(container.querySelector('img'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens the same picture, as an image, from the button and from the picture', () => {
    const { container } = render(<Enlargeable>{picture()}</Enlargeable>)
    fireEvent.click(screen.getByRole('button', { name: 'The diagram' }))
    const dialog = screen.getByRole('dialog', { name: 'The diagram' })
    const big = dialog.querySelector('img')
    expect(big.getAttribute('src')).toBe('data:image/svg+xml,x')
    expect(big.alt).toBe('The diagram')
    expect(big.style.width).toBe('1248px')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(container.querySelector('img'))
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('closes from its button, from the scrim, and from a picture that fits', () => {
    render(<Enlargeable>{picture()}</Enlargeable>)
    const button = screen.getByRole('button', { name: 'The diagram' })

    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: '×' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(button)
    fireEvent.click(screen.getByRole('dialog'))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(button)
    fireEvent.click(screen.getByRole('dialog').querySelector('img'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('stays open on a click on a picture the reader is panning across', () => {
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 390 })
    render(<Enlargeable minScale={0.75}>{picture()}</Enlargeable>)
    fireEvent.click(screen.getByRole('button', { name: 'The diagram' }))
    const big = screen.getByRole('dialog').querySelector('img')
    expect(big.style.width).toBe('1163px')
    fireEvent.click(big)
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('moves focus in, and gives it back', () => {
    render(<Enlargeable>{picture()}</Enlargeable>)
    const button = screen.getByRole('button', { name: 'The diagram' })
    button.focus()
    fireEvent.click(button)
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.activeElement).toBe(button)
  })

  it('takes the ground the picture sits on, which the portal leaves behind', () => {
    render(<Enlargeable style={{ '--section': 'rgb(1, 2, 3)' }}>{picture()}</Enlargeable>)
    fireEvent.click(screen.getByRole('button', { name: 'The diagram' }))
    expect(screen.getByRole('dialog').firstElementChild.style.background).toBe('rgb(1, 2, 3)')
  })

  describe('says nothing of its own', () => {
    const source = `flowchart LR\n  a --> b`

    it('tells a screen reader what the button does by its role, not in words', () => {
      render(<Enlargeable>{picture()}</Enlargeable>)
      const button = screen.getByRole('button', { name: 'The diagram' })
      expect(button.getAttribute('aria-haspopup')).toBe('dialog')
      expect(button.hasAttribute('title')).toBe(false)
    })

    it('closes with a symbol, and says which key does the same', () => {
      render(<Enlargeable>{picture()}</Enlargeable>)
      fireEvent.click(screen.getByRole('button', { name: 'The diagram' }))
      const close = screen.getByRole('button', { name: '×' })
      expect(close.getAttribute('aria-keyshortcuts')).toBe('Escape')
      expect(close.hasAttribute('title')).toBe(false)
    })

    it('takes the heading above a picture whose alt is a diagram\'s source', () => {
      render(
        <>
          <h2>Before</h2>
          <h2>How records flow</h2>
          <Enlargeable>{picture(undefined, { alt: source })}</Enlargeable>
          <h2>After</h2>
        </>,
      )
      fireEvent.click(screen.getByRole('button', { name: 'How records flow' }))
      const dialog = screen.getByRole('dialog', { name: 'How records flow' })
      // The picture inside keeps all of what its author wrote.
      expect(dialog.querySelector('img').alt).toBe(source)
    })

    it('takes the heading over an alt too long to be a name, and keeps the alt when there is none', () => {
      const long = 'x'.repeat(151)
      render(<><h3>Short</h3><Enlargeable>{picture(undefined, { alt: long })}</Enlargeable></>)
      expect(screen.getByRole('button', { name: 'Short' })).toBeTruthy()
      cleanup()
      render(<Enlargeable>{picture(undefined, { alt: long })}</Enlargeable>)
      expect(screen.getByRole('button', { name: long })).toBeTruthy()
    })

    it('with nothing to be named by, stays a target for a pointer alone', () => {
      const { container } = render(<Enlargeable>{picture(undefined, { alt: '' })}</Enlargeable>)
      expect(screen.queryByRole('button')).toBeNull()
      const button = container.querySelector('button')
      expect(button.getAttribute('aria-hidden')).toBe('true')
      expect(button.tabIndex).toBe(-1)

      fireEvent.click(button)
      const dialog = screen.getByRole('dialog')
      expect(dialog.hasAttribute('aria-label')).toBe(false)
    })
  })
})

describe('whole: what the box draws, opened', () => {
  const props = ['naturalWidth', 'naturalHeight']
  let rect
  let rects

  beforeEach(() => {
    for (const name of props) {
      Object.defineProperty(HTMLImageElement.prototype, name, { configurable: true, get() { return Number(this.dataset[name]) || 0 } })
    }
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1280 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
    rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
      return { top: 100, bottom: 286, left: 300, right: 988, width: 688, height: 186 }
    })
    // A version the page hides has no box, as `display: none` gives none.
    rects = vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function () {
      return this.dataset?.hidden ? [] : [{}]
    })
  })

  afterEach(() => {
    cleanup()
    rect.mockRestore()
    rects.mockRestore()
    for (const name of props) delete HTMLImageElement.prototype[name]
    document.body.style.overflow = ''
  })

  const versions = (
    <div>
      <img src="/light.png" alt="Light" data-hidden="1" data-natural-width="1550" data-natural-height="419" />
      <img src="/dark.png" alt="The diagram" data-natural-width="1550" data-natural-height="419" />
      <span className="words">Bonjour</span>
    </div>
  )

  it('measures and names the version the page shows', () => {
    render(<Enlargeable whole>{versions}</Enlargeable>)
    expect(screen.getByRole('button', { name: 'The diagram' })).toBeTruthy()
  })

  it('draws the box again at the open width, words and all, in its color context', () => {
    render(<div className="context-medium"><Enlargeable whole>{versions}</Enlargeable></div>)
    fireEvent.click(screen.getByRole('button', { name: 'The diagram' }))
    const dialog = screen.getByRole('dialog', { name: 'The diagram' })
    const frame = dialog.firstElementChild
    expect(frame.className).toContain('context-medium')
    expect(frame.firstElementChild.style.width).toBe('1248px')
    expect(dialog.querySelector('.words').textContent).toBe('Bonjour')
    expect([...dialog.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual(['/light.png', '/dark.png'])
  })

  it('without it, opens the picture alone, as before', () => {
    render(<div className="context-medium"><Enlargeable>{versions}</Enlargeable></div>)
    fireEvent.click(screen.getByRole('button', { name: 'The diagram' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog.querySelector('.words')).toBeNull()
    // The version the page showed, by its full address (`currentSrc || src`).
    expect(dialog.querySelector('img').getAttribute('src')).toMatch(/\/dark\.png$/)
    expect(dialog.firstElementChild.className).not.toContain('context-medium')
  })
})
