/**
 * `useSearch`: what a search box draws, as its visitor types and as answers come in.
 *
 * The server here answers when the test says so, since what goes wrong in a search box is mostly a
 * matter of which answer lands when.
 *
 * @vitest-environment jsdom
 */

import React from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { Website } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSearch } from '../src/index.js'
import { clearSearchCache } from '../src/search/providers/index-provider.js'

const entry = (n) => ({ id: `page:/p${n}`, type: 'page', route: `/p${n}`, href: `/p${n}`, title: `Page ${n}` })

/** A server that holds each request until `answer()`, and has as many results as it is given. */
function server({ found = 45 } = {}) {
  const state = { asked: [], waiting: [], away: false, found }
  vi.stubGlobal('fetch', (address) => new Promise((land) => {
    const url = new URL(address, 'http://localhost')
    if (url.pathname !== '/_search') return land({ ok: false, status: 404, json: async () => null })
    const asked = Object.fromEntries(url.searchParams)
    state.asked.push(asked)
    state.waiting.push(() => {
      const from = Number(asked.offset ?? 0)
      const to = from + Number(asked.limit)
      const all = asked.q === 'nobody' ? 0 : state.found
      land(state.away
        ? { ok: false, status: 503, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => ({ total: all, ...(to < all && { next: to }), results: Array.from({ length: Math.max(0, Math.min(to, all) - from) }, (_, i) => entry(from + i)) }) })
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

/** Types, and waits past the pause that a word being typed is given. */
const type = async (text, options) => {
  act(() => { got.query(text, options) })
  await pause(20)
}
/** Lets every request out by now be answered. */
const answer = async () => {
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
