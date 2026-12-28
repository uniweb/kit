/**
 * `useSearch`: what a search box draws, as its visitor types and as answers come in.
 *
 * The server here answers when the test says so, since what goes wrong in a search box is mostly a
 * matter of which answer lands when.
 *
 * @vitest-environment jsdom
 */

import React, { StrictMode, useEffect } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { Website } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSearch } from '../src/index.js'
import { clearSearchCache } from '../src/search/providers/index-provider.js'

const entry = (n) => ({ id: `page:/p${n}`, type: 'page', route: `/p${n}`, href: `/p${n}`, title: `Page ${n}` })

/** A server that holds each request until `answer()`. It finds 45 pages, or none for "nobody". */
function server() {
  const state = { asked: [], waiting: [], away: false, list: Array.from({ length: 45 }, (_, n) => entry(n)) }
  vi.stubGlobal('fetch', (address) => new Promise((land) => {
    const url = new URL(address, 'http://localhost')
    if (url.pathname !== '/_search') return land({ ok: false, status: 404, json: async () => null })
    const asked = Object.fromEntries(url.searchParams)
    state.asked.push(asked)
    state.waiting.push(() => {
      const from = Number(asked.offset ?? 0)
      const to = from + Number(asked.limit)
      const all = asked.q === 'nobody' ? [] : state.list
      land(state.away
        ? { ok: false, status: 503, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => ({ total: all.length, ...(to < all.length && { next: to }), results: all.slice(from, to) }) })
    })
  }))
  return state
}

const site = () =>
  new Website({ content: { pages: [{ route: '/', isIndex: true, title: 'Home', hasContent: true }], config: { name: 'T', defaultLanguage: 'en', services: { search: { endpoint: '/_search' } } } } })

const pause = (ms = 0) => act(() => new Promise((done) => setTimeout(done, ms)))

let got
let hosted
function Box({ website }) {
  got = useSearch(website, { debounceMs: 5 })
  return null
}

/** Waits for what the server has to have been sent, however long a busy computer takes to load a provider. */
const until = async (sent, what) => {
  for (let i = 0; !sent(); i++) {
    if (i === 400) throw new Error(`the server was never sent ${what}`)
    await pause(5)
  }
}
/** Types, and waits past the pause that a word being typed is given, until the server is asked. */
const type = async (text, options) => {
  const before = hosted.asked.length
  act(() => { got.query(text, options) })
  await pause(20)
  if (text) await until(() => hosted.asked.length > before, `“${text}”`)
}
/** Lets every request out by now be answered. There has to be one. */
const answer = async () => {
  await pause()
  await until(() => hosted.waiting.length, 'anything')
  for (const land of hosted.waiting.splice(0)) land()
  await pause()
}

beforeEach(() => {
  clearSearchCache()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  hosted = server()
  render(<Box website={site()} />)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('an answer and the box it lands in', () => {
  it('CONTROL: what was typed is found, and counted', async () => {
    await type('glacier')
    expect(got.isLoading).toBe(true)
    await answer()
    expect([got.isLoading, got.results.length, got.total, got.error]).toEqual([false, 10, 45, null])
  })

  it('⭐ with nothing drawn, words are being looked for from their first letter', async () => {
    // Else the box says "no results" of each word for as long as it is typed.
    act(() => { got.query('g') })
    expect([got.isLoading, hosted.asked.length]).toEqual([true, 0])
    act(() => { got.query('nobody') })
    await pause(20)
    await answer()
    expect([got.isLoading, got.results.length]).toEqual([false, 0])

    act(() => { got.query('nobody a') })
    expect(got.isLoading).toBe(true)
    act(() => { got.query('') })
    expect(got.isLoading).toBe(false)
  })

  it('while results are drawn, only once the server is asked: some boxes hide them meanwhile', async () => {
    await type('glacier')
    await answer()
    act(() => { got.query('glaciers') })
    expect([got.isLoading, got.results.length]).toEqual([false, 10])
    await pause(20)
    expect([got.isLoading, got.results.length]).toEqual([true, 10])
  })

  it('⭐ an answer on its way when the box is emptied is not drawn', async () => {
    await type('glacier')
    await type('')
    await answer()
    expect([got.results.length, got.total, got.isLoading]).toEqual([0, 0, false])
  })

  it('nor is one for words that others have followed', async () => {
    await type('nobody')
    await type('glacier')
    await answer()
    expect(got.results).toHaveLength(10)
  })

  it('⭐ a search that failed is an error, and one that found nothing is not', async () => {
    hosted.away = true
    await type('glacier')
    await answer()
    expect(got.error.message).toBe('Search endpoint returned 503')
    expect([got.results.length, got.total, got.isLoading]).toEqual([0, null, false])

    hosted.away = false
    await type('nobody')
    await answer()
    expect([got.results.length, got.total, got.error]).toEqual([0, 0, null])
  })
})

describe('the results after the first ones', () => {
  const drawn = () => got.results.map(({ id }) => id)
  const upTo = (n) => Array.from({ length: n }, (_, i) => entry(i).id)
  const more = async () => {
    act(() => { got.more() })
    await answer()
  }

  it('⭐ `more` adds as many again, to the last', async () => {
    await type('glacier', { limit: 20 })
    await answer()
    expect([drawn(), got.total, got.next]).toEqual([upTo(20), 45, 20])

    act(() => { got.more() })
    // The list stays while they come, and it isn't a search of its own.
    expect([drawn().length, got.loadingMore, got.isLoading]).toEqual([20, true, false])
    await answer()
    expect([drawn(), got.next, got.loadingMore]).toEqual([upTo(40), 40, false])

    await more()
    expect([drawn(), got.next]).toEqual([upTo(45), null])
    // After the last there is nothing to ask for.
    act(() => { got.more() })
    await pause(20)
    expect(hosted.asked.map(({ limit, offset }) => [limit, offset])).toEqual([['20', undefined], ['20', '20'], ['20', '40']])
  })

  it('narrowed as the search was', async () => {
    await type('glacier', { type: 'page', limit: 20 })
    await answer()
    await more()
    expect(hosted.asked.at(-1)).toEqual({ q: 'glacier', lang: 'en', limit: '20', offset: '20', type: 'page' })
  })

  it('called twice at once, as by a list that grows as it is scrolled, it asks once', async () => {
    await type('glacier')
    await answer()
    act(() => { got.more(); got.more() })
    act(() => { got.more() })
    await answer()
    expect([drawn(), hosted.asked.length]).toEqual([upTo(20), 2])
  })

  it('⭐ a part that fails leaves the list as it is, and calling `more` again asks again', async () => {
    await type('glacier')
    await answer()
    hosted.away = true
    await more()
    expect([drawn(), got.next, got.loadingMore, got.moreError.message, got.error]).toEqual([upTo(10), 10, false, 'Search endpoint returned 503', null])

    hosted.away = false
    await more()
    expect([drawn(), got.moreError]).toEqual([upTo(20), null])
  })

  it('⭐ a result that moved down the list meanwhile comes once', async () => {
    await type('glacier')
    await answer()
    hosted.list.unshift(entry(99))
    await more()
    expect(drawn()).toEqual(upTo(19))
    expect(got.total).toBe(46)
  })

  it('⭐ a count that is unknown stays so', async () => {
    // A server that knows no `type`: its first part has a section in it, which is left out, and its second none.
    hosted.list[3] = { ...entry(3), type: 'section' }
    await type('glacier', { type: 'page' })
    await answer()
    await answer()
    expect([got.results.length, got.total]).toEqual([10, null])
    await more()
    expect([got.results.length, got.total]).toEqual([20, null])
  })

  it('a server that names no result has all of them drawn', async () => {
    hosted.list = hosted.list.map((result) => ({ ...result, id: undefined }))
    await type('glacier')
    await answer()
    await more()
    expect(got.results).toHaveLength(20)
  })

  it('⭐ other words end it: their results are drawn, and never the rest of the ones before', async () => {
    await type('glacier')
    await answer()
    act(() => { got.more() })
    await type('nobody')
    expect(got.loadingMore).toBe(false)
    await answer()
    expect([drawn(), got.total, got.next, got.loadingMore]).toEqual([[], 0, null, false])
  })

  it('and while they are looked for, there is no more of the ones before', async () => {
    await type('glacier')
    await answer()
    await type('nobody')
    act(() => { got.more() })
    await pause()
    expect([got.next, got.loadingMore, hosted.asked.map(({ q }) => q)]).toEqual([10, false, ['glacier', 'nobody']])
  })

  it('so do an emptied box and `clear`', async () => {
    for (const leave of [() => type(''), async () => act(() => got.clear())]) {
      await type('glacier')
      await answer()
      act(() => { got.more() })
      await leave()
      await answer()
      expect([drawn(), got.next, got.loadingMore, got.moreError]).toEqual([[], null, false, null])
    }
  })

  it('a signal given for the first results is not for the rest', async () => {
    const controller = new AbortController()
    const fetched = vi.spyOn(globalThis, 'fetch')
    await type('glacier', { signal: controller.signal })
    await answer()
    await more()
    expect(fetched.mock.calls.map(([, { signal }]) => signal)).toEqual([controller.signal, undefined])
  })

  it('a page of the results takes the place of the ones drawn', async () => {
    await type('glacier', { limit: 20, offset: 20 })
    await answer()
    expect([drawn(), got.total, got.next]).toEqual([upTo(40).slice(20), 45, 40])
    await more()
    expect(drawn()).toEqual(upTo(45).slice(20))
  })
})

describe('a search its visitor comes back to', () => {
  /** A search page, whose words are in its address. */
  function Page({ website, text = 'glacier' }) {
    got = useSearch(website, { debounceMs: 5 })
    useEffect(() => { got.query(text, { limit: 20 }) }, [text])
    return <p>{got.results.length}</p>
  }
  let website
  beforeEach(() => {
    cleanup()
    website = site()
  })
  const opened = (at = '/', props) => {
    website.activePage = website.pages.find(({ route }) => route === at) ?? { route: at }
    return render(<Page website={website} {...props} />, { wrapper: StrictMode })
  }

  it('⭐ is as long as they had made it, at once and with nothing asked', async () => {
    const page = opened()
    await pause(20)
    await answer()
    act(() => { got.more() })
    await answer()
    expect([got.results.length, got.next]).toEqual([40, 40])
    page.unmount()

    const asked = hosted.asked.length
    const { container } = opened()
    expect([container.textContent, got.total, got.next, got.isLoading]).toEqual(['40', 45, 40, false])
    await pause(20)
    expect(hosted.asked).toHaveLength(asked)

    act(() => { got.more() })
    await answer()
    expect([got.results.length, got.next]).toEqual([45, null])
  })

  it('is asked again where they had seen only the first results, and on another page', async () => {
    let page = opened()
    await pause(20)
    await answer()
    page.unmount()
    page = opened()
    expect(got.results).toHaveLength(0)
    await pause(20)
    await answer()
    act(() => { got.more() })
    await answer()
    page.unmount()

    opened('/elsewhere')
    expect(got.results).toHaveLength(0)
  })
})
