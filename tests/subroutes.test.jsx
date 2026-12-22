/**
 * A page that owns the path below its address (`subroutes: true`): every address below it that
 * reaches no page below it is that page, and its code reads the rest, its subroute, from the site's own
 * answer (`@uniweb/core/resolve-route`) — `useSubroute`, `Subroutes`, `SubrouteLink`. These run
 * against a site's real graph and resolver, with the page drawn made active, as the runtime does,
 * and its router stood in for.
 *
 * @vitest-environment jsdom
 */

import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { cleanup, render, renderHook, screen } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Subroutes, SubrouteLink, useSubroute } from '../src/index.js'

const page = (route, extra = {}) => ({ route, title: route, sections: [{ type: 'Text' }], ...extra })
const PAGES = [
  page('/', { isIndex: true }),
  page('/about'),
  page('/board', { subroutes: true, sections: [{ type: 'Board' }] }),
  page('/board/settings'),
]

/**
 * A site at `pathname`, with the page that address names active, as the runtime makes it, and its
 * router stood in for: `navigate` records each navigation, `notFound` what a host's render hears.
 */
function site(pathname, { config = {}, pages = PAGES, link = true } = {}) {
  globalThis.uniweb = undefined
  const uniweb = createUniweb({ pages, config: { name: 'T', defaultLanguage: 'en', languages: ['en', 'fr'], ...config } })
  const navigate = vi.fn()
  const notFound = vi.fn()
  uniweb.routingComponents = {
    useLocation: () => ({ pathname, search: '', hash: '', state: null, key: 'k' }),
    useNavigate: () => (to, options) => navigate(to, options),
    notFound,
    ...(link ? { Link: ({ to, replace, ...props }) => createElement('a', { ...props, href: `router:${to}`, 'data-replace': replace ? 'yes' : undefined }) } : {}),
  }
  const shown = uniweb.activeWebsite.getPage(pathname)
  if (shown) uniweb.activeWebsite.setActivePage(shown)
  return { uniweb, navigate, notFound }
}

afterEach(() => {
  cleanup()
  globalThis.uniweb = undefined
})

describe('useSubroute', () => {
  it('reads the address below the page, and `/` at the page itself', () => {
    site('/board/members/42')
    expect(renderHook(() => useSubroute()).result.current.path).toBe('/members/42')
    site('/board/')
    expect(renderHook(() => useSubroute()).result.current.path).toBe('/')
  })

  it('goes to another from the page’s own address, a query kept and a leading slash optional', () => {
    const { navigate } = site('/board/members/42')
    const { result } = renderHook(() => useSubroute())
    result.current.navigate('/members')
    result.current.navigate('notices?unread=1', { replace: true })
    result.current.navigate('/')
    expect(navigate.mock.calls).toEqual([['/board/members', undefined], ['/board/notices?unread=1', { replace: true }], ['/board', undefined]])
  })

  it('⭐ in the reader’s language: the page’s route translated, the subroute never', () => {
    const { navigate } = site('/fr/conseil/membres/42', {
      config: { activeLocale: 'fr', i18n: { routeTranslations: { fr: { '/board': '/conseil' } } } },
    })
    const { result } = renderHook(() => useSubroute())
    expect(result.current.path).toBe('/membres/42')
    result.current.navigate('/notices')
    expect(navigate).toHaveBeenCalledWith('/fr/conseil/notices', undefined)
  })

  it('at the site’s root', () => {
    const { navigate } = site('/members/42', { pages: [page('/', { isIndex: true, subroutes: true }), page('/about')] })
    const { result } = renderHook(() => useSubroute())
    expect(result.current.path).toBe('/members/42')
    result.current.navigate('/notices')
    expect(navigate).toHaveBeenCalledWith('/notices', undefined)
  })

  it('a parametric page: the record’s page, its own route the one the address names', () => {
    const pages = [page('/', { isIndex: true }), page('/projects/:id', { isDynamic: true, paramName: 'id', subroutes: true })]
    const { navigate } = site('/projects/7/files/a', { pages })
    const { result } = renderHook(() => useSubroute())
    expect(result.current.path).toBe('/files/a')
    result.current.navigate('/files/b')
    expect(navigate).toHaveBeenCalledWith('/projects/7/files/b', undefined)
  })

  it('`href` is the whole address with the deployment base, for an `<a>` or a copied link', () => {
    const { uniweb } = site('/board/members/42')
    uniweb.activeWebsite.setBasePath('/club')
    expect(renderHook(() => useSubroute()).result.current.href('/members/7')).toBe('/club/board/members/7')
  })

  it('keeps `navigate` while the page stays, so an effect that names it runs once', () => {
    site('/board/members/42')
    const { result, rerender } = renderHook(() => useSubroute())
    const first = result.current.navigate
    rerender()
    expect(result.current.navigate).toBe(first)
  })

  it('`/` on a page that owns no path below it, and below one that does, on a page of its own', () => {
    site('/about')
    expect(renderHook(() => useSubroute()).result.current.path).toBe('/')
    site('/board/settings')
    expect(renderHook(() => useSubroute()).result.current.path).toBe('/')
  })
})

describe('Subroutes', () => {
  const Member = ({ id, label }) => createElement('p', null, `${label} ${id}`)
  const routes = {
    '/': createElement('p', null, 'all members'),
    '/members/new': createElement('p', null, 'a new member'),
    '/members/:id': createElement(Member, { label: 'member' }),
    '/files/:path*': ({ path }) => createElement('p', null, `file ${path}`),
  }

  it('draws the state whose pattern matches, given what it captured as props', () => {
    site('/board/members/42')
    render(<Subroutes routes={routes} />)
    expect(screen.getByText('member 42')).toBeTruthy()
  })

  it('a static pattern wins over one with a parameter, whatever the order', () => {
    site('/board/members/new')
    render(<Subroutes routes={routes} />)
    expect(screen.getByText('a new member')).toBeTruthy()
  })

  it('the page itself, and a final `:name*` taking the rest', () => {
    site('/board')
    render(<Subroutes routes={routes} />)
    expect(screen.getByText('all members')).toBeTruthy()
    cleanup()
    site('/board/files/2026/minutes.pdf')
    render(<Subroutes routes={routes} />)
    expect(screen.getByText('file 2026/minutes.pdf')).toBeTruthy()
  })

  it('⭐ `notFound` for a subroute no pattern names, said to the render, which a host sends as not found', () => {
    const { notFound } = site('/board/nowhere/at/all')
    render(<Subroutes routes={routes} notFound={<p>no such state</p>} />)
    expect(screen.getByText('no such state')).toBeTruthy()
    expect(notFound).toHaveBeenCalled()
    cleanup()
    site('/board/nowhere/at/all')
    expect(render(<Subroutes routes={routes} />).container.innerHTML).toBe('')
  })

  it('CONTROL — the page’s own address is never not found, whatever the patterns: the site names it', () => {
    const { notFound } = site('/board')
    render(<Subroutes routes={{ '/members': <p>members</p> }} notFound={<p>none</p>} />)
    expect(screen.getByText('none')).toBeTruthy()
    expect(notFound).not.toHaveBeenCalled()
  })

  it('on a page that owns no path below it, the page itself: its `/`', () => {
    const { notFound } = site('/about')
    render(<Subroutes routes={routes} />)
    expect(screen.getByText('all members')).toBeTruthy()
    expect(notFound).not.toHaveBeenCalled()
  })
})

describe('SubrouteLink', () => {
  it('is the site’s own link, to the subroute’s whole address', () => {
    site('/board/members/42')
    render(<SubrouteLink to="/members" replace className="tab">Members</SubrouteLink>)
    const link = screen.getByText('Members')
    expect(link.getAttribute('href')).toBe('router:/board/members')
    expect(link.getAttribute('data-replace')).toBe('yes')
    expect(link.className).toBe('tab')
  })

  it('says `aria-current="page"` on the subroute it names, and only there', () => {
    site('/board/members')
    render(
      <nav>
        <SubrouteLink to="/members">Members</SubrouteLink>
        <SubrouteLink to="/notices">Notices</SubrouteLink>
      </nav>,
    )
    expect(screen.getByText('Members').getAttribute('aria-current')).toBe('page')
    expect(screen.getByText('Notices').getAttribute('aria-current')).toBeNull()
  })

  it('⭐ the same address in a server’s render and the browser’s, in the reader’s language', () => {
    // A server's location is the page's route and the subroute, unprefixed; the browser's carries the
    // locale's prefix and translated route. The link is made from the page, so both write one href.
    const config = { activeLocale: 'fr', i18n: { routeTranslations: { fr: { '/board': '/conseil' } } } }
    site('/board/membres', { config, link: false })
    const server = renderToStaticMarkup(<SubrouteLink to="/notices">Avis</SubrouteLink>)
    site('/fr/conseil/membres', { config, link: false })
    const browser = renderToStaticMarkup(<SubrouteLink to="/notices">Avis</SubrouteLink>)
    expect(server).toContain('href="/fr/conseil/notices"')
    expect(browser).toBe(server)
  })

  it('outside a site’s router, an `<a>` with the deployment base', () => {
    const { uniweb } = site('/board/members/42', { link: false })
    uniweb.activeWebsite.setBasePath('/club')
    render(<SubrouteLink to="/notices">Notices</SubrouteLink>)
    expect(screen.getByText('Notices').getAttribute('href')).toBe('/club/board/notices')
  })
})
