/**
 * A search of one entity type, one part of the site or one kind of result.
 *
 * It has to find the same things wherever it is answered: from an index ranked in the browser, or
 * from a server, which cuts at `limit` before the browser sees anything and so has to be told what
 * was asked. One site here, asked both ways, whose papers answer better than its people do.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Website } from '@uniweb/core'
import { createSearchClient } from '../src/search/client.js'
import { clearSearchCache } from '../src/search/providers/index-provider.js'

// As a hosted site holds them: the foundation's own `@/person` is `@acme/person` here.
const QUERIES = {
  papers: { schema: '@std/publication' },
  people: { schema: '@acme/person' },
  board: { schema: '@acme/person', limit: 1 },
  news: { schema: '@std/article' },
  weather: { url: 'https://weather.example/today.json' },
}

const SHOWN = { '/people': '/personnes', '/people/:slug': '/personnes/:slug' }
const inFrench = (route) => route.replace(/^\/people(?=\/|$)/, '/personnes')

const PAGES = [
  { route: '/', isIndex: true, title: 'Home', hasContent: true },
  { route: '/papers', title: 'Papers', hasContent: true },
  { route: '/people', title: 'People', hasContent: true },
  { route: '/people-and-places', title: 'Glacier walks', hasContent: true },
]

function site({ search, activeLocale = 'en', queries = QUERIES }) {
  const at = activeLocale === 'fr' ? inFrench : (route) => route
  return new Website({
    content: {
      pages: PAGES.map((page) => ({ ...page, route: at(page.route) })),
      config: {
        name: 'T',
        defaultLanguage: 'en',
        activeLocale,
        languages: ['en', 'fr'],
        i18n: { routeTranslations: { fr: SHOWN } },
        queries,
        search,
      },
    },
  })
}

const record = (group, route, title, content = 'glacier') => ({ id: `record:${group}:${route}`, type: 'record', group, route, href: route, title, content })

// Best first, as a server answers them. A title counts for more than a body, so the browser's
// engine puts them in the same order.
const ENTRIES = [
  record('papers', '/papers/retreat', 'Glacier retreat'),
  record('papers', '/papers/mass', 'Glacier mass'),
  record('papers', '/papers/melt', 'Glacier melt'),
  { id: 'page:/people-and-places', type: 'page', route: '/people-and-places', href: '/people-and-places', title: 'Glacier walks', content: 'glacier' },
  record('people', '/people/ada', 'Ada'),
  record('board', '/people/bo', 'Bo'),
  record('news', '/news/thaw', 'Thaw'),
]

const json = (body) => ({ ok: true, status: 200, json: async () => body })

/** A host that looks only where it is asked to, then cuts: each parameter compared as it is written. */
function host(entries) {
  return vi.fn(async (address) => {
    const asked = Object.fromEntries(new URL(address).searchParams)
    const found = entries.filter(
      (entry) =>
        (!asked.schema || QUERIES[entry.group]?.schema === asked.schema) &&
        (!asked.type || entry.type === asked.type) &&
        (!asked.route || entry.route === asked.route || entry.route.startsWith(`${asked.route}/`))
    )
    return json({ results: found.slice(0, Number(asked.limit)), total: found.length })
  })
}

/** A server of a site's own, which knows only `q`, `lang` and `limit`. */
const plainServer = (entries) =>
  vi.fn(async (address) => json({ results: entries.slice(0, Number(new URL(address).searchParams.get('limit'))), total: entries.length }))

const staticHost = (entries) => vi.fn(async () => json({ entries }))

const ENDPOINT = { provider: 'endpoint', endpoint: '_search' }

function client({ answers, search, ...rest }) {
  vi.stubGlobal('fetch', answers)
  return createSearchClient(site({ search, ...rest }), { useStorage: false })
}

const routes = ({ results }) => results.map((result) => result.route).sort()
const askedOf = (answers) => Object.fromEntries(new URL(answers.mock.calls[0][0]).searchParams)

beforeEach(() => {
  clearSearchCache()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe.each([
  ['a server', ENDPOINT, host],
  ['an index read in the browser', { provider: 'index' }, staticHost],
])('from %s', (_name, search, answersWith) => {
  const ask = (options, rest) => client({ answers: answersWith(ENTRIES), search, ...rest }).queryWithTotal('glacier', options)

  it('CONTROL: a search of everything is cut at its limit, and the papers fill it', async () => {
    expect(await ask({ limit: 2 }).then(routes)).toEqual(['/papers/mass', '/papers/retreat'].sort())
  })

  it('⭐ a search for one type finds its records, whatever answers better', async () => {
    const answer = await ask({ schema: '@/person', limit: 2 })
    expect(routes(answer)).toEqual(['/people/ada', '/people/bo'])
    expect(answer.total).toBe(2)
  })

  it('and counts every one of them before its limit', async () => {
    const answer = await ask({ schema: '@/person', limit: 1 })
    expect(answer.results).toHaveLength(1)
    expect(answer.total).toBe(2)
  })

  it('a type is named as the foundation names it, or in full', async () => {
    expect(routes(await ask({ schema: '@acme/person' }))).toEqual(['/people/ada', '/people/bo'])
    expect(routes(await ask({ schema: '@std/article' }))).toEqual(['/news/thaw'])
  })

  it('a type none of the site\'s queries reads finds nothing, and nothing is asked for', async () => {
    const answers = answersWith(ENTRIES)
    const answer = await client({ answers, search }).queryWithTotal('glacier', { schema: '@other/person' })
    expect(answer).toEqual({ results: [], total: 0, next: null })
    expect(answers).not.toHaveBeenCalled()
  })

  it('where two types share a name, the one written as asked is meant', async () => {
    const queries = { theirs: { schema: '@std/person' }, people: { schema: '@/person' } }
    const entries = [record('theirs', '/theirs/cy', 'Cy'), record('people', '/people/ada', 'Ada')]
    const answers = answersWith === host ? plainServer(entries) : staticHost(entries)
    expect(routes(await client({ answers, search, queries }).queryWithTotal('glacier', { schema: '@/person' }))).toEqual(['/people/ada'])
  })

  it('⭐ a part of the site is a page and what is under it, by whole segments', async () => {
    for (const route of ['/people', '/people/']) {
      const answer = await ask({ route })
      expect(routes(answer)).toEqual(['/people/ada', '/people/bo'])
      expect(answer.total).toBe(2)
    }
  })

  it('and the whole site is everything', async () => {
    expect((await ask({ route: '/' })).total).toBe(ENTRIES.length)
  })

  it('the three narrow together', async () => {
    expect(routes(await ask({ type: 'page', route: '/people-and-places' }))).toEqual(['/people-and-places'])
    expect(routes(await ask({ type: 'record', schema: '@/person', route: '/people/ada' }))).toEqual(['/people/ada'])
    expect(await ask({ type: 'page', schema: '@/person' })).toEqual({ results: [], total: 0, next: null })
  })
})

describe('what a server is asked', () => {
  it('⭐ the type as the site\'s queries spell it, with the kind and the route', async () => {
    const answers = host(ENTRIES)
    await client({ answers, search: ENDPOINT }).query('glacier', { schema: '@/person', type: 'record', route: '/people/', limit: 5 })
    expect(askedOf(answers)).toEqual({ q: 'glacier', lang: 'en', limit: '5', schema: '@acme/person', type: 'record', route: '/people' })
  })

  it('CONTROL: a search of everything is asked as before', async () => {
    const answers = host(ENTRIES)
    await client({ answers, search: ENDPOINT }).query('glacier', { route: '/' })
    expect(askedOf(answers)).toEqual({ q: 'glacier', lang: 'en', limit: '10' })
  })

  it('a route goes as the language of the search shows it, and its results come back at their own', async () => {
    const answers = host(ENTRIES.map((entry) => ({ ...entry, route: inFrench(entry.route), href: inFrench(entry.route) })))
    const answer = await client({ answers, search: ENDPOINT, activeLocale: 'fr' }).queryWithTotal('glacier', { route: '/people' })
    expect(askedOf(answers)).toMatchObject({ lang: 'fr', route: '/personnes' })
    expect(routes(answer)).toEqual(['/people/ada', '/people/bo'])
    expect(answer.total).toBe(2)
  })
})

describe('a server that knows none of the three', () => {
  const ask = (options) => client({ answers: plainServer(ENTRIES), search: ENDPOINT }).queryWithTotal('glacier', options)

  it('answers from everything, and what was not asked for is left out, with no count', async () => {
    expect(await ask({ schema: '@/person' }).then((answer) => [routes(answer), answer.total])).toEqual([['/people/ada', '/people/bo'], null])
    expect(await ask({ schema: '@/person', limit: 2 })).toEqual({ results: [], total: null, next: null })
  })
})

describe("a foundation's own transport", () => {
  it('is handed the type as the foundation wrote it', async () => {
    const query = vi.fn(async () => [])
    await createSearchClient(site({ search: { provider: 'mine' } }), { transports: { mine: { query } } }).query('glacier', { schema: '@/person' })
    expect(query.mock.calls[0][1]).toMatchObject({ schema: '@/person' })
  })
})
