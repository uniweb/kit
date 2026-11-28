/**
 * @vitest-environment jsdom
 *
 * useColorContext — the color context a section renders in. A section pinned to light or dark,
 * its own; a section that follows the site, the site's current scheme [2026-09-28]; a surface that
 * follows the scheme, what it is in the current one: `medium`, and a site's own with a dark
 * version, are dark under a dark scheme [2026-11-28].
 */

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { useColorContext } from '../src/hooks/useThemeData.js'

function Probe({ block }) {
  return <i data-context={useColorContext(block)} />
}
const contextOf = (block) => renderToStaticMarkup(<Probe block={block} />).match(/data-context="(\w+)"/)[1]

afterEach(() => {
  document.documentElement.classList.remove('scheme-dark', 'scheme-light')
})

describe('useColorContext', () => {
  it('a section pinned to light or dark renders in it, whatever the scheme', () => {
    document.documentElement.classList.add('scheme-dark')
    expect(contextOf({ themeName: 'light' })).toBe('light')
    expect(contextOf({ themeName: 'dark' })).toBe('dark')
  })

  it('medium follows the scheme: medium under a light one, dark under a dark one', () => {
    expect(contextOf({ themeName: 'medium' })).toBe('medium')
    document.documentElement.classList.add('scheme-dark')
    expect(contextOf({ themeName: 'medium' })).toBe('dark')
  })

  it('a site\'s own surface is dark under a dark scheme where it has a dark version, else light', () => {
    const website = { themeData: { contexts: { brand: {}, mint: {} }, darkContexts: { brand: {} } } }
    expect(contextOf({ themeName: 'brand', website })).toBe('light')
    document.documentElement.classList.add('scheme-dark')
    expect(contextOf({ themeName: 'brand', website })).toBe('dark')
    expect(contextOf({ themeName: 'mint', website })).toBe('light')
  })

  it('a section that follows the site renders in the site’s scheme', () => {
    expect(contextOf({ themeName: '' })).toBe('light')
    document.documentElement.classList.add('scheme-dark')
    expect(contextOf({ themeName: '' })).toBe('dark')
  })

  it('a context that is not one of the three follows the site', () => {
    document.documentElement.classList.add('scheme-dark')
    expect(contextOf({ themeName: 'gray' })).toBe('dark')
  })
})
