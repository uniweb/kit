/**
 * The `endpoint` search provider — ask a server.
 *
 * What this buys over a downloaded index is not better matching; it is *when
 * the index can be built*. A local index contains what existed at build time,
 * so records that arrive from an API afterwards can never be in it. A server
 * can index them, and can be told to re-index without the site being rebuilt.
 *
 * Nothing here is specific to any host. The endpoint is a declared path and the
 * response envelope is sniffed, so this works against a self-hosted search API
 * as readily as against a managed one. A backend whose shape is genuinely
 * different wants a foundation-supplied transport, which is the open end of the
 * seam — the same escalation `fetcher:` offers.
 */

import { emptyResult } from '@uniweb/projections/search/result'
import { resolveServiceUrl } from '../../utils/services.js'
import { ownRoutes } from '../own-route.js'
import { narrowing } from '../narrow.js'

/**
 * Resolve a declared endpoint against the site's base path.
 *
 * A declared endpoint is base-RELATIVE, and that is the whole point: one
 * spelling has to work when the site is served from the root, from a
 * subdirectory (`base: /docs/`), and from a backend subpath. It mirrors how the
 * runtime's default fetcher resolves its base rather than assuming the origin
 * root, and it is what lets a host expose search as a subroute of the path it
 * already serves the site from, with no framework change.
 *
 * An absolute URL is passed through untouched, for a search service on another
 * origin. Nothing declared yields `''` — see below.
 *
 * ## ⛔ THERE IS NO DEFAULT ENDPOINT — removed 2026-09-06
 *
 * This returned `'_search'` when nothing was declared, and it was the ONE
 * site-visible service path the framework constructed rather than read. It is
 * gone, and search now behaves like every other service: **a declared target or
 * nothing.** *[Diego, 2026-09-06: "I doubt we need an exception for `/_`."]*
 *
 * ⭐ **Why the default was a liability, not a convenience.** A `/_` path is the
 * host's to name and to switch on or off per site; a framework constant
 * competes with that, and the two can disagree with nothing failing. The
 * docblock that used to sit here spent twenty lines explaining that the default
 * must never be reachable from the host tier, because collapsing *offered*
 * (`{endpoint}`) into *declined* (`{}`) is silent — an entitled site drawing no
 * search box. Deleting the constant deletes the hazard and the explanation.
 * `client.js`'s decline branch is unchanged and still pinned by
 * `tests/search-host-decline.test.js`.
 *
 * @param {string} endpoint - Declared endpoint (relative or absolute)
 * @param {string} basePath - `website.basePath`, normalized without a trailing slash
 * @returns {string} the resolved URL, or `''` when nothing is declared
 */
export function resolveEndpointUrl(endpoint, basePath = '') {
  return resolveServiceUrl(endpoint, basePath)
}

/** How many are asked for to make up for what was left out: as many as a host gives at once. */
const LONGER_PART = 50

/**
 * Pull the result array out of a response envelope.
 *
 * Deliberately tolerant: `results` is our own shape, `hits` and `items` are the
 * two next most common spellings, and a bare array covers the rest. Anything
 * further afield is a transport's job, not a guessing game here.
 *
 * @param {*} payload
 * @returns {Object[]}
 */
function extractResults(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.results)) return payload.results
  if (Array.isArray(payload?.hits)) return payload.hits
  if (Array.isArray(payload?.items)) return payload.items
  return []
}

/**
 * Normalize one server result into the shared contract.
 *
 * @param {Object} raw
 * @param {(route: string) => string} own - a page's own route, from the one the index names it by
 * @returns {Object}
 */
function normalize(raw, own) {
  const route = raw?.route ?? ''
  const anchor = raw?.anchor ?? null

  return {
    ...emptyResult(),
    id: raw?.id ?? '',
    type: raw?.type ?? '',
    route: own(route),
    // Prefer a server-built href; fall back to composing one, so a backend that
    // returns only route + anchor still yields a working link.
    href: raw?.href ?? (anchor ? `${route}#${anchor}` : route),
    title: raw?.title ?? '',
    pageTitle: raw?.pageTitle ?? '',
    excerpt: raw?.excerpt ?? '',
    snippetHtml: raw?.snippetHtml ?? '',
    sectionId: raw?.sectionId ?? null,
    anchor,
    description: raw?.description ?? null,
    component: raw?.component ?? null,
    snippetText: raw?.snippetText ?? null,
    matches: raw?.matches ?? null,
    // ⭐ `group` — the named set a record came from, renamed from `collection`
    // 2026-08-27 with @uniweb/projections. "Collection" is framework's BUILD
    // concept; a hosted site's records come from a folder and have no collection,
    // so the word did not survive the lane it was travelling into.
    // ⚠️ `collection` is still read as a fallback: a search index is a PUBLISHED
    // ARTIFACT, and a site that has not rebuilt since the rename is still serving
    // the old key. Dropping it would blank the field for every such site.
    group: raw?.group ?? raw?.collection ?? null,
    item: raw?.item ?? null
  }
}

/**
 * Part of the server's own list: `size` results of it from `from` on.
 *
 * @param {URL} address - the endpoint's, with the words, the language and what the search is narrowed to
 * @returns {Promise<{ from: number, found: Object[], total: number|null, next: number|null }>} `next`:
 *   where the list goes on, or null where the server says nothing of it
 */
async function askServer(address, { from, size, signal, own }) {
  const url = new URL(address)
  url.searchParams.set('limit', String(size))
  // The first part is asked for as it is of a server that knows no other.
  if (from) url.searchParams.set('offset', String(from))

  const response = await fetch(url.toString(), {
    signal,
    headers: { Accept: 'application/json' }
  })

  if (!response.ok) {
    // ⛔ A HOST'S DECLINE TEXT IS A DIAGNOSTIC, NEVER VISITOR COPY.
    //
    // This block used to argue the opposite — that an endpoint "explains
    // why, in words meant for a visitor", so kit should carry that sentence
    // up for a foundation to render. That is wrong, and it was ruled
    // against on 2026-08-25: a control for a service the site does not have
    // must not be DRAWN in the first place, so there is no place for an
    // apology and nothing for a visitor to read. A site with no search is
    // not broken; it simply has no search, the same way it has no contact
    // form when submissions are not enabled.
    //
    // Two reasons it cannot be visitor copy even if one wanted it to be:
    // it reports the operator's provisioning state to the public, and it
    // arrives in one language from a service layer, bypassing the site's
    // localization entirely. Any text a visitor reads is site content.
    //
    // ⇒ The message is kept because a developer reading a console needs
    // more than "403". `isEnabled()` is what a foundation asks, and it is
    // false long before this line runs.
    //
    // ⛔ THE HOST'S SENTENCE GOES TO THE CONSOLE, NEVER INTO THE THROW.
    // `useSearch` exposes `error`, so what is thrown here is framework's own
    // words: a foundation that draws it never shows a visitor a sentence about
    // someone's provisioning state.
    let declined
    try {
      declined = (await response.json())?.error
    } catch {
      /* not JSON — the status is all there is */
    }
    if (typeof declined === 'string' && declined.trim()) {
      // Developer register: a console reader needs more than a number.
      console.warn(`[uniweb] search endpoint declined: ${declined.trim()}`)
    }
    throw new Error(`Search endpoint returned ${response.status}`)
  }

  const payload = await response.json()
  return {
    from,
    found: extractResults(payload).map((raw) => normalize(raw, own)),
    total: Number.isInteger(payload?.total) ? payload.total : null,
    // ⛔ A place further on in this list, and nothing else. Other servers name `next` too, for the
    // address of a page, and one that doesn't go forward would be asked for forever.
    next: Number.isInteger(payload?.next) && payload.next > from ? payload.next : null
  }
}

/**
 * Create an `endpoint` provider bound to a Website.
 *
 * @param {Object} website - Website instance from @uniweb/core
 * @param {Object} [options]
 * @param {string} [options.endpoint] - Base-relative path or absolute URL
 * @returns {{query: Function, preload: Function, clearCache: Function}}
 */
export function createEndpointProvider(website, options = {}) {
  const { endpoint } = options

  return {
    async query(text, { limit = 10, offset = 0, signal, ...options } = {}) {
      // ⛔ No declared target, nowhere to go. With no default endpoint (see
      // `resolveEndpointUrl`) an empty resolution would otherwise become a
      // request to the site's own root, which answers HTML and parses as no
      // results — a misconfiguration wearing the shape of an empty index.
      const resolved = resolveEndpointUrl(endpoint, website.basePath)
      if (!resolved) {
        throw new Error(
          'search provider "endpoint" has no endpoint: declare one in the site config, ' +
            'or let the host offer the service.'
        )
      }
      const { findsNothing, asked, holds } = narrowing(website, options)
      if (findsNothing) return { results: [], total: 0, next: null }

      const address = new URL(
        resolved,
        // A base is required to parse a relative path; in a non-browser context
        // (tests, SSR) there is no location, so use a placeholder we strip below.
        typeof window !== 'undefined' ? window.location.origin : 'http://localhost'
      )
      address.searchParams.set('q', text)
      address.searchParams.set('lang', website.getActiveLocale())
      // What the search is narrowed to, said to the server too, since it cuts at `limit` first.
      for (const [name, value] of Object.entries(asked)) address.searchParams.set(name, value)

      const own = ownRoutes(website)
      const ask = (from, size) => askServer(address, { from, size, signal, own })

      const first = await ask(offset, limit)
      // A server that says where its list goes on can be asked for it from any place in it.
      const goesOn = offset > 0 || first.next !== null
      const results = []
      let leftOut = false
      let next = null

      // Applied here as well, because an endpoint of a site's own isn't expected to
      // know `schema`, `type` or `route`. One that does has looked only there, and this
      // finds nothing to take away.
      const take = (part) => {
        next = part.next
        for (const [i, result] of part.found.entries()) {
          if (!holds(result)) leftOut = true
          else if (results.length < limit) results.push(result)
          else {
            next = goesOn ? part.from + i : null
            return
          }
        }
      }
      take(first)

      // ⭐ WHAT IS LEFT OUT IS MADE UP FOR, from further down the server's list: it cut that list at
      // `limit` before anything was left out. On a site with three versions of its docs, the reader of
      // one saw three or four results of the ten asked for. It is asked once more, for a longer part,
      // which is nearly always enough; where it isn't, `next` goes on from there.
      if (leftOut && next !== null && results.length < limit) {
        try {
          take(await ask(next, Math.max(limit, LONGER_PART)))
        } catch (err) {
          // What came first stands, and `next` still says where the rest begins.
          if (err?.name === 'AbortError') throw err
        }
      }

      // How many matched, when the endpoint says. Null when it does not, and
      // null is a real answer — see `total` in client.js.
      //
      // ⚠️ Discarded when anything was left out, because then the server counted a
      // DIFFERENT set: its number describes matches we just narrowed away. Reporting it
      // would render "showing 3 of 47" beside a filter that produced the 3 —
      // a number that is not wrong about anything the reader can see, which is
      // the worst kind. We cannot recompute it either: what arrived was already
      // capped, so the filtered count is a floor, not a total. Nor does the server's count stand on a
      // site with several versions of its docs: it isn't told which one is read, and counts them all.
      return { results, total: leftOut || options.keep ? null : first.total, next }
    },

    // Nothing to warm: there is no index to download. Defined so every provider
    // answers the same calls.
    async preload() {},

    clearCache() {}
  }
}
