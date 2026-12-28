/**
 * A search's results past the first ones: `offset` and `next`.
 *
 * However it is cut, and whoever answers it, the parts put together have to be the list: each result
 * once, in one order, to the last. So most of what is here goes through a whole list, part by part, and
 * compares it with the list itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Website } from '@uniweb/core'
import { createSearchClient } from '../src/search/client.js'
import { clearSearchCache } from '../src/search/providers/index-provider.js'

const QUERIES = { people: { schema: '@acme/person' }, papers: { schema: '@std/publication' } }

const page = (route) => ({ route, title: route, hasContent: true })
const DOCS = ['/', '/docs', '/docs/a', '/docs/v1', '/docs/v1/a', '/docs/v2', '/docs/v2/a'].map(page)

/** A site, read at `at`. */
function site({ search = { provider: 'endpoint', endpoint: '_search' }, pages = [page('/')], at = '/' } = {}) {
  const website = new Website({ content: { pages, config: { name: 'T', defaultLanguage: 'en', queries: QUERIES, search } } })
  website.activePage = website.pages.find(({ route }) => route === at)
  return website
}

const result = (route, group = null) => ({ id: route, type: group ? 'record' : 'page', group, route, href: route, title: route, content: 'glacier' })
/** 137 results, the best first: a paper, a person, a paper, a paper, a person… */
const MIXED = Array.from({ length: 137 }, (_, i) => (i % 3 === 1 ? result(`/people/${i}`, 'people') : result(`/papers/${i}`, 'papers')))
const PEOPLE = MIXED.filter(({ group }) => group === 'people')

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })
const askedIn = (address) => Object.fromEntries(new URL(address, 'http://localhost').searchParams)

/**
 * A search server, as the docs describe one: part of its list, and where the list goes on. `narrows`:
 * whether it looks only for the type it is asked for. `most`: how many it gives at once.
 */
function server(list, { narrows = true, most = 50, away = () => false } = {}) {
  const asked = []
  const answers = vi.fn(async (address) => {
    if (!String(address).includes('_search')) return json(null, 404)
    const { limit, offset, schema } = askedIn(address)
    asked.push(askedIn(address))
    if (away(asked.at(-1))) return json({}, 503)
    const all = narrows && schema ? list.filter(({ group }) => QUERIES[group]?.schema === schema) : list
    const from = Number(offset ?? 0)
    const to = from + Math.min(Number(limit), most)
    return json({ total: all.length, ...(to < all.length && { next: to }), results: all.slice(from, to) })
  })
  vi.stubGlobal('fetch', answers)
  return asked
}

const client = (website = site()) => createSearchClient(website, { useStorage: false })
const routes = (results) => results.map(({ route }) => route)

/** Every part of a search, to its last. */
async function parts(search, options = {}) {
  const all = []
  for (let offset = 0; offset !== null; offset = all.at(-1).next) {
    expect(all.length).toBeLessThan(500)
    all.push(await search.queryWithTotal('glacier', { ...options, offset }))
  }
  return all
}
const wholeOf = async (search, options) => routes((await parts(search, options)).flatMap(({ results }) => results))

beforeEach(() => {
  clearSearchCache()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe.each([
  ['a server', () => server(MIXED), { provider: 'endpoint', endpoint: '_search' }],
  ['an index read in the browser', () => vi.stubGlobal('fetch', vi.fn(async () => json({ entries: MIXED }))), { provider: 'index' }],
])('from %s', (_name, answers, search) => {
  const SIZES = [1, 7, 10, 20, 50, 137, 200]
  beforeEach(() => { answers() })

  it('⭐ the parts put together are the list, whatever their size', async () => {
    const whole = await wholeOf(client(site({ search })), { limit: 50 })
    expect([...whole].sort()).toEqual(routes(MIXED).sort())
    for (const limit of SIZES) expect(await wholeOf(client(site({ search })), { limit })).toEqual(whole)
  })

  it('each says how many match, and where the one after it begins', async () => {
    const all = await parts(client(site({ search })), { limit: 50 })
    expect(all.map(({ results, total, next }) => [results.length, total, next])).toEqual([[50, 137, 50], [50, 137, 100], [37, 137, null]])
  })

  it('a list that ends with a part has none after it', async () => {
    const [first, second, ...rest] = await parts(client(site({ search })), { limit: 23, schema: '@/person' })
    expect([first.next, second.next, rest.length, PEOPLE.length]).toEqual([23, null, 0, 46])
  })

  it('a search of one type goes to its last', async () => {
    for (const limit of [7, 20]) expect((await wholeOf(client(site({ search })), { limit, schema: '@/person' })).sort()).toEqual(routes(PEOPLE).sort())
  })

  it('past the end there is nothing, and after nothing there is no more', async () => {
    expect(await client(site({ search })).queryWithTotal('glacier', { offset: 500 })).toMatchObject({ results: [], next: null })
    expect((await client(site({ search })).queryWithTotal('glacier', { schema: '@other/type' })).next).toBeNull()
    expect((await client(site({ search })).queryWithTotal('  ')).next).toBeNull()
  })

  it('a page of the results is asked for by where it begins, a number or none', async () => {
    const whole = await wholeOf(client(site({ search })), { limit: 50 })
    const third = await client(site({ search })).query('glacier', { limit: 20, offset: 40 })
    expect(routes(third)).toEqual(whole.slice(40, 60))
    for (const offset of [undefined, null, NaN, -20]) expect(routes(await client(site({ search })).query('glacier', { limit: 20, offset }))).toEqual(whole.slice(0, 20))
  })
})

describe('what a server is asked, and what it says', () => {
  it('⭐ the first part is asked for as it always was, and a later one says where it begins', async () => {
    const asked = server(MIXED)
    await client().queryWithTotal('glacier', { limit: 20 })
    await client().queryWithTotal('glacier', { limit: 20, offset: 40, schema: '@/person' })
    expect(asked).toEqual([
      { q: 'glacier', lang: 'en', limit: '20' },
      { q: 'glacier', lang: 'en', limit: '20', offset: '40', schema: '@acme/person' },
    ])
  })

  it('⭐ a server that knows no `offset` has one part, however many it counts', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ total: 137, results: MIXED.slice(0, 10) })))
    expect(await client().queryWithTotal('glacier')).toMatchObject({ total: 137, next: null })
  })

  it('a `next` that is no place further on is none: the address of a page, or where it already is', async () => {
    for (const next of ['https://search.example/?page=2', '10', 0, -1, 2.5, null, true]) {
      vi.stubGlobal('fetch', vi.fn(async () => json({ results: MIXED.slice(0, 10), next })))
      expect((await client().queryWithTotal('glacier')).next).toBeNull()
    }
    vi.stubGlobal('fetch', vi.fn(async () => json({ results: MIXED.slice(0, 10), next: 20 })))
    expect((await client().queryWithTotal('glacier', { offset: 20 })).next).toBeNull()
  })

  it('a server that gives fewer at once than it is asked for has its list gone through all the same', async () => {
    server(MIXED, { most: 20 })
    expect(await wholeOf(client(), { limit: 50 })).toEqual(routes(MIXED))
  })

  it('and one that gives more is cut here, with nothing passed over', async () => {
    vi.stubGlobal('fetch', vi.fn(async (address) => {
      const from = Number(askedIn(address).offset ?? 0)
      return json({ results: MIXED.slice(from, from + 25), ...(from + 25 < MIXED.length && { next: from + 25 }) })
    }))
    expect(await wholeOf(client(), { limit: 10 })).toEqual(routes(MIXED))
  })
})

describe('a later part that fails', () => {
  it('⭐ says so, leaves the index alone, and can be asked for again', async () => {
    let gone = true
    const asked = server(MIXED, { away: ({ offset }) => offset && gone })
    const search = client()
    await search.queryWithTotal('glacier')
    const failed = await search.queryWithTotal('glacier', { offset: 10 })
    expect(failed).toMatchObject({ results: [], next: null, error: { message: 'Search endpoint returned 503' } })
    expect([search.getProviderName(), fetch.mock.calls.length, asked.length]).toEqual(['endpoint', 2, 2])

    gone = false
    expect(routes((await search.queryWithTotal('glacier', { offset: 10 })).results)).toEqual(routes(MIXED.slice(10, 20)))
  })
})

describe('what the browser leaves out of a server\'s answer', () => {
  it('⭐ is made up for, with one more question, and nothing is lost or given twice', async () => {
    const asked = server(MIXED, { narrows: false })
    const first = await client().queryWithTotal('glacier', { schema: '@/person', limit: 10 })
    expect(routes(first.results)).toEqual(routes(PEOPLE.slice(0, 10)))
    expect(first.total).toBeNull()
    expect(asked.map(({ limit, offset }) => [limit, offset])).toEqual([['10', undefined], ['50', '10']])

    for (const limit of [1, 3, 10, 20, 50]) expect(await wholeOf(client(), { schema: '@/person', limit })).toEqual(routes(PEOPLE))
  })

  it('is not asked of a server whose `next` is no place further on', async () => {
    for (const next of ['https://search.example/?page=2', 0]) {
      const answers = vi.fn(async () => json({ results: MIXED.slice(0, 10), next }))
      vi.stubGlobal('fetch', answers)
      expect(await client().queryWithTotal('glacier', { schema: '@/person', limit: 10 })).toMatchObject({ results: { length: 3 }, next: null })
      expect(answers).toHaveBeenCalledTimes(1)
    }
  })

  it('CONTROL: where nothing is left out, there is one question', async () => {
    const asked = server(MIXED)
    await client().queryWithTotal('glacier', { schema: '@/person', limit: 10 })
    expect(asked).toHaveLength(1)
  })

  it('where that question fails, what came first stands, and the rest begins where it ended', async () => {
    let gone = true
    server(MIXED, { narrows: false, away: ({ offset }) => offset && gone })
    const search = client()
    const first = await search.queryWithTotal('glacier', { schema: '@/person', limit: 10 })
    expect([routes(first.results), first.next, first.error]).toEqual([routes(PEOPLE.slice(0, 3)), 10, undefined])
    gone = false
    const second = await search.queryWithTotal('glacier', { schema: '@/person', limit: 10, offset: first.next })
    expect(routes(second.results)).toEqual(routes(PEOPLE.slice(3, 13)))
  })
})

describe('a site with several versions of its docs', () => {
  // Each page three times in a row, as pages that differ by a word or two rank: the latest's, v1's, v2's.
  const inVersion = (id, i) => result(id ? `/docs/${id}/p${i}` : `/docs/p${i}`)
  const ALL = Array.from({ length: 40 }, (_, i) => [inVersion('', i), inVersion('v1', i), inVersion('v2', i)]).flat()
  const of = (id) => Array.from({ length: 40 }, (_, i) => inVersion(id, i).route)
  const reading = (at) => client(site({ pages: DOCS, at }))

  it('⭐ the reader of one gets as many as asked for, then the rest of them', async () => {
    server(ALL)
    for (const [at, id] of [['/docs/a', ''], ['/docs/v1/a', 'v1']]) {
      expect(routes((await reading(at).queryWithTotal('glacier', { limit: 10 })).results)).toEqual(of(id).slice(0, 10))
      for (const limit of [4, 10, 25]) expect(await wholeOf(reading(at), { limit })).toEqual(of(id))
    }
  })

  it('a server counts every version, so its count is of no use to the reader of one', async () => {
    // Nothing is left out of this part, and the count would pass for theirs.
    server([...ALL.filter(({ route }) => !/v\d/.test(route)), ...ALL.filter(({ route }) => /v\d/.test(route))])
    expect(await reading('/docs/a').queryWithTotal('glacier', { limit: 10 })).toMatchObject({ results: { length: 10 }, total: null })
  })

  it('⭐ where an older version has none, the latest answers, and gives the rest too', async () => {
    server(ALL.filter(({ route }) => !route.startsWith('/docs/v1/')))
    const website = site({ pages: DOCS, at: '/docs/v1/a' })
    const first = await client(website).queryWithTotal('glacier', { limit: 10 })
    expect(routes(first.results)).toEqual(of('').slice(0, 10))
    // Another client goes on, as a search box drawn again has one of its own.
    const second = await client(website).queryWithTotal('glacier', { limit: 10, offset: first.next })
    expect(routes(second.results)).toEqual(of('').slice(10, 20))
  })

  it('and where it has some, the rest are its own', async () => {
    server(ALL.filter(({ route }) => !route.startsWith('/docs/v1/') || route === '/docs/v1/p0'))
    expect(await wholeOf(reading('/docs/v1/a'), { limit: 10 })).toEqual(['/docs/v1/p0'])
  })
})

describe("a foundation's own transport", () => {
  const asks = (query) => createSearchClient(site({ search: { provider: 'mine' } }), { transports: { mine: { query } } })

  it('is told where to begin, and says where its list goes on', async () => {
    const query = vi.fn(async (_text, { limit, offset }) => ({ results: MIXED.slice(offset, offset + limit), next: offset + limit < MIXED.length ? offset + limit : null }))
    expect(await wholeOf(asks(query), { limit: 50 })).toEqual(routes(MIXED))
    expect(query.mock.calls.map(([, { offset }]) => offset)).toEqual([0, 50, 100])
  })

  it('one that says nothing of it has one part', async () => {
    expect((await asks(async () => MIXED.slice(0, 10)).queryWithTotal('glacier')).next).toBeNull()
    expect((await asks(async () => ({ results: MIXED.slice(0, 10), total: 137 })).queryWithTotal('glacier')).next).toBeNull()
  })
})
