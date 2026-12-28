/**
 * `useFetched`, and `useWholeRecord` over it, on the renders in between: what they say on the very render a
 * request appears or changes, before any effect has run. A component reads that render like any other.
 *
 * @vitest-environment jsdom
 */

import React, { useState } from 'react'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { createUniweb } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useCacheEntry, useFetched, useWholeRecord } from '../src/index.js'

const PEOPLE = { ada: { $name: 'ada', about: { bio: 'Ada wrote programs' } }, bo: { $name: 'bo', about: { bio: 'Bo sails' } } }
let asked
beforeEach(() => {
  asked = []
  globalThis.uniweb = undefined
  createUniweb({ config: { defaultLanguage: 'en', queries: { people: { schema: '@acme/person' } } }, pages: [{ route: '/', title: 'H', sections: [] }] }, null, [], {
    defaultFetcher: { resolve: async ({ path }) => (asked.push(path), path.includes('nobody') ? { data: null, error: 'HTTP 404' } : { data: PEOPLE[path.match(/(\w+)\.json/)[1]] }) },
  })
})
afterEach(cleanup)

const at = (name) => (name ? { path: `/data/people/${name}.json`, as: 'people' } : null)

describe('a request that appears or changes', () => {
  it('⭐ is loading from the render it appears in: the example in the docs opens without `full` being null', async () => {
    let open
    const Card = ({ person }) => {
      const [shown, setShown] = useState(false)
      open = () => setShown(true)
      const { data: full, loading } = useWholeRecord(shown ? person : null, { query: 'people' })
      return shown ? (loading ? <i>…</i> : <p>{full.about.bio}</p>) : null
    }
    const { container } = render(<Card person={{ $name: 'ada', name: 'Ada' }} />)
    act(() => open())
    expect(container.innerHTML).toBe('<i>…</i>')
    await waitFor(() => expect(container.innerHTML).toBe('<p>Ada wrote programs</p>'))
  })

  it('never answers with the one before it', async () => {
    const seen = []
    const Show = ({ name }) => {
      const { data, loading, error } = useFetched(at(name))
      seen.push([name, loading ? 'loading' : (error ?? data?.$name ?? null)])
      return null
    }
    const { rerender } = render(<Show name="ada" />)
    await waitFor(() => expect(seen.at(-1)).toEqual(['ada', 'ada']))
    rerender(<Show name="bo" />)
    await waitFor(() => expect(seen.at(-1)).toEqual(['bo', 'bo']))
    rerender(<Show name="ada" />) // held: no wait at all
    rerender(<Show name="nobody" />)
    await waitFor(() => expect(seen.at(-1)).toEqual(['nobody', 'HTTP 404']))
    rerender(<Show name={null} />)
    expect(seen.at(-1)).toEqual([null, null])
    const said = Object.groupBy(seen, ([name]) => name)
    expect(new Set(said.bo.map(([, what]) => what))).toEqual(new Set(['loading', 'bo']))
    expect(new Set(said.nobody.map(([, what]) => what))).toEqual(new Set(['loading', 'HTTP 404']))
    expect(asked).toEqual(['/data/people/ada.json', '/data/people/bo.json', '/data/people/nobody.json'])
  })

  it('useCacheEntry reads the entry of the request it is given, and hears when one lands', async () => {
    const seen = []
    const website = globalThis.uniweb.activeWebsite
    const Peek = ({ name }) => {
      seen.push([name, useCacheEntry(at(name))?.data?.$name ?? null])
      return null
    }
    await website.fetcher.dispatch(at('ada'), { website })
    const { rerender } = render(<Peek name="ada" />)
    expect(seen[0]).toEqual(['ada', 'ada'])
    rerender(<Peek name="bo" />)
    expect(seen.filter(([name]) => name === 'bo').map(([, what]) => what)).not.toContain('ada')
    await act(async () => { await website.fetcher.dispatch(at('bo'), { website }) })
    expect(seen.at(-1)).toEqual(['bo', 'bo'])
    rerender(<Peek name={null} />)
    expect(seen.at(-1)).toEqual([null, null])
  })
})
