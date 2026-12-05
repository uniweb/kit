/**
 * A heading's anchor is its own on its page.
 *
 * ⛔ Until 2026-12-05 every heading's anchor was made from its text alone, so two headings with the same
 * text, a changelog's Added under each release or a reference's Example under each entry, had one
 * anchor: a link to the second, and a contents entry for it, landed on the first. The page's headings are
 * numbered in order now, as GitHub numbers a file's, and the renderer and the contents list number them
 * alike because they ask the same function about the same parsed elements.
 */
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Website } from '@uniweb/core'
import { headingAnchor, headingId, numberAnchors } from '../src/utils/index.js'
import { headingsFromContent } from '../src/hooks/useHeadings.js'
import { Render } from '../src/styled/Render/index.jsx'

const plain = (text) => ({ authored: null, text })

describe('numberAnchors', () => {
  it('numbers a repeated heading as GitHub does: example, example-1, example-2', () => {
    expect(numberAnchors([plain('Example'), plain('Example'), plain('Example')])).toEqual(['example', 'example-1', 'example-2'])
  })

  it('leaves headings that differ as their text makes them', () => {
    expect(numberAnchors([plain('Install'), plain('Configure'), plain('Été 2026')])).toEqual(['install', 'configure', headingId('Été 2026')])
  })

  it('never gives an anchor another heading already has, one made from its own text included', () => {
    // "Example 1" makes `example-1`, which the second "Example" already took.
    expect(numberAnchors([plain('Example'), plain('Example'), plain('Example 1')])).toEqual(['example', 'example-1', 'example-1-1'])
  })

  it("keeps an author's own id, and numbers around it wherever it stands", () => {
    expect(numberAnchors([plain('Setup'), { authored: 'setup-1', text: 'Mine' }, plain('Setup')])).toEqual(['setup', 'setup-1', 'setup-2'])
  })

  it('gives a heading with no letters no anchor, as before', () => {
    expect(numberAnchors([plain('—'), plain('—')])).toEqual(['', ''])
  })
})

describe('a page with headings repeated across its sections', () => {
  const heading = (level, text) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] })
  const para = (text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
  const doc = (...content) => ({ type: 'doc', content })

  const website = new Website({
    content: {
      config: { name: 'T', defaultLanguage: 'en' },
      pages: [
        {
          route: '/changes',
          title: 'Changes',
          sections: [
            { content: doc(para('Every release.'), heading(2, '2.0'), heading(3, 'Added'), para('One.'), heading(3, 'Fixed'), para('Two.')) },
            { content: doc(para('Before that.'), heading(2, '1.0'), heading(3, 'Added'), para('Three.'), heading(3, 'Fixed'), para('Four.')) },
          ],
        },
      ],
    },
    foundation: { default: {} },
  })
  const page = website.pages.find((p) => p.route === '/changes')
  const blocks = page.getBodyBlocks()

  it('lists each heading with an anchor of its own, numbered in the order they stand', () => {
    expect(headingsFromContent(page).map((h) => h.id)).toEqual(['2-0', 'added', 'fixed', '1-0', 'added-1', 'fixed-1'])
  })

  // What useWebsite() reads while the renderer draws (renderer-coverage.test.jsx has the same).
  const withWebsite = (fn) => {
    const prev = globalThis.uniweb
    globalThis.uniweb = {
      activeWebsite: { basePath: '', getRoutingComponents: () => ({}), localize: (v, d = '') => v ?? d },
      routingComponents: {},
    }
    try {
      return fn()
    } finally {
      globalThis.uniweb = prev
    }
  }

  it('stamps the same anchors where the renderer draws them, so each entry leads to its heading', () => {
    const drawn = blocks
      .map((block) => withWebsite(() => renderToStaticMarkup(<Render content={block.parsedContent} block={block} />)))
      .join('')
      .match(/<h[1-6] id="([^"]*)"/g)
      .map((tag) => tag.match(/id="([^"]*)"/)[1])
    expect(drawn).toEqual(headingsFromContent(page).map((h) => h.id))
  })

  it('answers the same for a foundation that draws a heading of its own', () => {
    const second = blocks[1].parsedContent.sequence.find((e) => e.type === 'heading' && e.text === 'Added')
    expect(headingAnchor(second, blocks[1])).toBe('added-1')
  })

  it('gives a heading outside the page its text\'s anchor, unnumbered', () => {
    expect(headingAnchor({ type: 'heading', level: 2, text: 'Added' })).toBe('added')
    expect(headingAnchor({ type: 'heading', level: 2, text: 'Added' }, {})).toBe('added')
  })
})
