/**
 * useSubroute — the part of the address that belongs to the page.
 *
 * An address has two parts. The site's part says which page, and the page's part is its state:
 * its query and fragment, and, on a page that says `subroutes: true` in its config, the path below
 * its own address too. Every address below such a page that reaches no page below it is that page,
 * and its code draws the state the rest of the address names: a members' area at `/board` shows
 * `/board/members/42` as its `/members/42`, a document viewer a document's path, a map a place.
 * Each is a state of one page, which keeps its title, its head and its one entry in the sitemap;
 * a page made from a record for each address is a parametric page (`[slug]`) instead.
 *
 * `@uniweb/core/resolve-route` says which part is the page's, so this reads it from the site's own
 * answer for the address (`subroute`): the same in the browser and in the first view a host
 * renders, in every language, wherever the site puts the page.
 *
 * @example
 * const { path, navigate } = useSubroute()
 * // on /board/members/42, under a page at /board that says `subroutes: true`: path is '/members/42'
 * navigate('/members')   // to /board/members — or /fr/conseil/members for a French reader
 *
 * @returns {{ path: string, navigate: (to: string, options?: { replace?: boolean }) => void, href: (to: string) => string }}
 *   `path`: the subroute, decoded and without a trailing slash, `/` at the page itself and on a page
 *   that owns no path below it. `navigate(to, options)`: to another, written from the page's own
 *   address (`/members/42`, a query or a fragment included). `href(to)`: its whole address with the
 *   site's base, for an `<a>`, a copied link or `window.open`.
 */

import { useCallback, useRef } from 'react'
import { useRouting } from './useRouting.js'
import { useWebsite } from './useWebsite.js'
import { applyBasePath, resolveRoute as localizedRoute } from '../utils/href.js'

/** The subroute an address names, as the site answers it: `/` where the page owns none below it. */
export function subrouteAt(website, pathname) {
  const subroute = website?.resolveRoute?.(pathname || '/')?.subroute
  return typeof subroute === 'string' ? subroute : '/'
}

/** A subroute written from the page's own address, split: its path, `/` first, and its query or fragment. */
export function subrouteParts(to) {
  const text = typeof to === 'string' ? to.trim() : ''
  const cut = text.search(/[?#]/)
  const path = (cut < 0 ? text : text.slice(0, cut)).replace(/^\/+|\/+$/g, '')
  return { path: path ? `/${path}` : '/', suffix: cut < 0 ? '' : text.slice(cut) }
}

/**
 * The site's route of a subroute of the page on screen, as its links name pages: its own route,
 * canonical, then the subroute. Kit's `Link` and `localizedRoute` give it the reader's language,
 * whose translation of the page's route reaches what is below it, and never the subroute itself.
 */
export function subrouteRoute(website, to) {
  const { path, suffix } = subrouteParts(to)
  const page = website?.activePage
  const own = page?.getNavRoute?.() ?? page?.route ?? '/'
  const route = path === '/' ? own : own === '/' ? path : `${own}${path}`
  return route + suffix
}

export function useSubroute() {
  const { useLocation, useNavigate } = useRouting()
  const { website } = useWebsite()
  const location = useLocation()
  const navigateTo = useNavigate()
  // The router's `navigate` may be made anew on every render; the one given out is stable.
  const latest = useRef(navigateTo)
  latest.current = navigateTo

  const navigate = useCallback(
    (to, options) => latest.current?.(localizedRoute(subrouteRoute(website, to), website), options),
    [website],
  )
  const href = useCallback(
    (to) => applyBasePath(localizedRoute(subrouteRoute(website, to), website), website?.basePath || ''),
    [website],
  )

  return { path: subrouteAt(website, location?.pathname), navigate, href }
}

export default useSubroute
