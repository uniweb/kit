/**
 * A search result names its page by the page's own route, whichever way the index names it.
 *
 * A host's index names a page by the route the reader's language shows, a static build's by the
 * page's own, and a component compares a result with the site's pages, the versions they hold and a
 * `route` filter. One site here, asked both ways.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Website } from '@uniweb/core'
import { createSearchClient } from '../src/search/client.js'
import { clearSearchCache } from '../src/search/providers/index-provider.js'

const SHOWN = { '/docs': '/documentation', '/docs/install': '/documentation/installer', '/news': '/nouvelles', '/news/:slug': '/nouvelles/:slug' }
const shown = (route) => SHOWN[route] ?? route.replace(/^\/docs(?=\/|$)/, '/documentation').replace(/^\/news(?=\/|$)/, '/nouvelles')

const PAGES = [
  { route: '/', isIndex: true, title: 'Accueil', hasContent: true },
  { route: '/docs', title: 'Documentation', hasContent: true },
  { route: '/docs/install', parent: '/docs', title: 'Installer', hasContent: true },
  { route: '/docs/v1', parent: '/docs', title: 'v1', hasContent: true },
  { route: '/docs/v1/install', parent: '/docs/v1', title: 'Installer', hasContent: true },
  { route: '/news', title: 'Nouvelles', hasContent: true },
  { route: '/news/:slug', parent: '/news', title: 'Nouvelle', isDynamic: true, hasContent: true, sections: [] },
]

function site({ hosted, activeLocale = 'fr', search }) {
  const at = hosted && activeLocale === 'fr' ? shown : (route) => route
  return new Website({
    content: {
      pages: PAGES.map((page) => ({ ...page, route: at(page.route), ...(page.parent ? { parent: at(page.parent) } : {}) })),
      config: { name: 'T', defaultLanguage: 'en', activeLocale, languages: ['en', 'fr'], i18n: { routeTranslations: { fr: SHOWN } }, search },
    },
  })
}

const entry = (route, anchor) => ({ id: `${route}#${anchor ?? ''}`, type: 'page', route, href: anchor ? `${route}#${anchor}` : route, title: 'Installer', content: 'installer' })
const FOUND = ['/docs/install', '/docs/v1/install', '/news/opening', '/']

beforeEach(() => {
  clearSearchCache()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const answers = (body) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => body })))
const ways = [
  ["a host's endpoint", { provider: 'endpoint', endpoint: '_search' }, (entries) => ({ results: entries })],
  ['an index read in the browser', { provider: 'index' }, (entries) => ({ entries })],
]

describe.each(ways)('from %s', (_name, search, body) => {
  const asked = async ({ hosted, activeLocale, options }) => {
    const at = hosted ? shown : (route) => route
    answers(body(FOUND.map((route) => entry(at(route), 'steps'))))
    const website = site({ hosted, activeLocale, search })
    return createSearchClient(website, { useStorage: false }).query('installer', options)
  }

  it('⭐ a result has the route its page has, in a language with addresses of its own', async () => {
    const results = await asked({ hosted: true })
    // The page being read is the latest, so the older version's page is left out, as in a build.
    expect(results.map((result) => result.route).sort()).toEqual(['/', '/docs/install', '/news/opening'])
    expect(results.map((result) => result.route).sort()).toEqual((await asked({ hosted: false })).map((result) => result.route).sort())
  })

  it('and a link that reaches it', async () => {
    const website = site({ hosted: true, search })
    for (const result of await asked({ hosted: true })) {
      const [path] = result.href.split('#')
      expect(website.getPage(`/fr${path}`).route).toBe(result.route)
    }
  })

  it("⭐ a search limited to a part of the site finds what is there", async () => {
    for (const hosted of [true, false]) {
      expect((await asked({ hosted, options: { route: '/docs' } })).map((result) => result.route)).toEqual(['/docs/install'])
    }
  })

  it("CONTROL — in the site's own language nothing is renamed", async () => {
    expect((await asked({ hosted: false, activeLocale: 'en' })).map((result) => result.route).sort()).toEqual(['/', '/docs/install', '/news/opening'])
  })
})
