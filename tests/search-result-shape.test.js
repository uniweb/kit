/**
 * The local provider's results are the engine's (`searchResult` in `@uniweb/projections/search`),
 * the call a server answering search makes too. Its snippet marks what the ranking matched by the
 * engine's fold: `cafe` ranks a page holding "café", so the snippet marks "café". ⛔ Until
 * 2026-10-23 it matched with a lowercase `indexOf` and marked nothing there, and a record's
 * `group` and `item` never reached its result.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createIndexProvider, clearSearchCache } from '../src/search/providers/index-provider.js'
import { createSearchClient } from '../src/search/client.js'
import { Website } from '@uniweb/core'
import { generateRecordSearchIndex } from '@uniweb/projections'

const ENTRIES = [
  { id: 'page:/menu', type: 'page', route: '/menu', title: 'Menu', content: 'Le café est ouvert tous les jours.' },
  { id: 'record:dishes:soup', type: 'record', group: 'dishes', route: '/dishes/soup', title: 'Soup',
    content: 'A soup served with café au lait.', item: { title: 'Soup' } },
]

const website = { getSearchIndexUrl: () => '/search-index.json', isSearchEnabled: () => true }

beforeEach(() => {
  globalThis.window = { localStorage: null }
  globalThis.fetch = vi.fn(async () => ({
    ok: true, status: 200,
    json: async () => ({ entries: ENTRIES }),
    headers: { get: () => null },
  }))
  clearSearchCache()
})

afterEach(() => {
  clearSearchCache()
  delete globalThis.window
  delete globalThis.fetch
  vi.restoreAllMocks()
})

describe('the index provider shapes results with the engine', () => {
  it('marks "café" for the query cafe', async () => {
    const { results } = await createIndexProvider(website).query('cafe', { limit: 10 })
    const menu = results.find((r) => r.id === 'page:/menu')
    expect(menu.snippetHtml).toBe('Le <mark>café</mark> est ouvert tous les jours.')
    expect(menu.matches).toEqual([{ key: 'content', indices: [[3, 6]] }])
  })

  it("carries a record's group and display fields", async () => {
    const { results } = await createIndexProvider(website).query('soup', { limit: 10 })
    expect(results[0]).toMatchObject({ id: 'record:dishes:soup', group: 'dishes', item: { title: 'Soup' }, href: '/dishes/soup' })
  })
})

// What answered a search may hold no foundation, so an entity whose title is made of several fields comes
// back without it. The browser holds the foundation, and a result carries the entity's fields.
describe('a result for an entity is called what the page about it is', () => {
  // What a foundation's build writes into its entry for a type whose schema gives a title.
  const joined = (...fields) => (entity) => ({ title: fields.map((field) => entity[field]).filter(Boolean).join(' ') })
  const foundation = { default: { previews: { '@/person': joined('first', 'last'), '@/course': joined('id', 'topic'), '@/report': joined('code', 'headline') } } }
  const queries = { people: { schema: '@/person' }, courses: { schema: '@/course' }, reports: { schema: '@/report' }, news: { schema: '@/article' } }

  /** What a visitor is shown for these results, on a real site whose search answers with them. */
  async function shown(results, { site = new Website({ content: { config: { queries }, pages: [] }, foundation }) } = {}) {
    const search = createSearchClient(site, { provider: 'mine', transports: { mine: { query: async () => results } } })
    return (await search.query('a')).map((r) => [r.title, r.pageTitle])
  }
  /** A record's result as an index makes it: with its type's title, or, where no foundation was at hand, without. */
  const result = (query, record, { named = false } = {}) => {
    const preview = foundation.default.previews[queries[query].schema]
    const [entry] = generateRecordSearchIndex(query, { pattern: `/${query}/:slug` }, [named ? { ...record, $title: preview(record).title } : record], 'en').entries
    return { ...entry, pageTitle: entry.title }
  }
  const twice = (title) => [title, title]

  it('⭐ by its type, whatever the search called it: nothing, its file’s name, or one field', async () => {
    const alice = { first: 'Alice', last: 'Tremblay' }
    const hits = [
      { ...result('people', { $name: 'x', ...alice }), title: '', pageTitle: '' },
      result('people', { $name: 'alice', ...alice }),
      result('people', { $name: 'alice', ...alice, title: 'Professor' }),
    ]
    expect(hits.map((hit) => hit.title)).toEqual(['', 'alice', 'Professor'])
    expect(await shown(hits)).toEqual([twice('Alice Tremblay'), twice('Alice Tremblay'), twice('Alice Tremblay')])
    expect(hits[0].title).toBe('') // a provider's own objects are never written to
  })

  // ⛔ In kit 1.8.16 the visitor was shown "Cells" and "P-7": a result's `item` leaves out a field named
  // `id`, and one over 200 characters.
  it('⛔ a title made from the whole record stays, where the result carries a part of it', async () => {
    const headline = 'What a river remembers '.repeat(13).trim()
    const hits = [
      result('courses', { $name: 'cells', id: 'BIO-101', topic: 'Cells' }, { named: true }),
      result('reports', { $name: 'p7', code: 'P-7', headline }, { named: true }),
    ]
    expect(hits.map((hit) => hit.item)).toEqual([{ topic: 'Cells' }, { code: 'P-7' }])
    expect(await shown(hits)).toEqual([twice('BIO-101 Cells'), twice(`P-7 ${headline}`)])
    // By whole words: "Li" is no part of "Lisbon".
    const li = { ...result('people', { $name: 'x', first: 'Li' }), title: 'Lisbon' }
    expect(await shown([li])).toEqual([twice('Li')])
  })

  // ⛔ In kit 1.8.16 this one was shown as "setup.md".
  it('⛔ a type that says nothing leaves the title the search gave, a foundation’s own search included', async () => {
    const own = { type: 'record', group: 'files', route: '/docs/setup', title: 'Setting up your account', pageTitle: 'Setting up your account', item: { name: 'setup.md' } }
    const page = { type: 'page', route: '/about', title: 'About', pageTitle: 'About' }
    const article = result('news', { $name: 'thaw', title: 'Spring thaw' })
    expect(await shown([own, page, article])).toEqual([twice(own.title), twice('About'), twice('Spring thaw')])
  })

  it('CONTROL — with a core that lacks the method, each keeps the title it came with', async () => {
    const hit = result('people', { $name: 'alice', first: 'Alice', last: 'Tremblay' })
    expect(await shown([hit], { site: { isSearchEnabled: () => true } })).toEqual([twice('alice')])
  })
})
