/**
 * `useRecords`: a section's records, narrowed by what its visitor chooses, and past the first page.
 *
 * The site here is a real one (`createUniweb`), and its records are answered as a records service answers
 * them: the query's set, then what is taken of it (`evaluateQuery`). `Section` stands in for the renderer,
 * giving the component what the store resolved.
 *
 * @vitest-environment jsdom
 */

import React, { StrictMode, useEffect, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { createUniweb, evaluateQuery } from '@uniweb/core'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { usePageState, useQueryable, useRecords, useWholeRecord } from '../src/index.js'

// 200 people, of whom one in ten is not active: 100 in science, 80 active in arts.
const PEOPLE = Array.from({ length: 200 }, (_, i) => ({
  $uuid: `p${i}`,
  name: `Name${String(i).padStart(3, '0')}`,
  active: i % 10 !== 9,
  unit: i % 2 ? 'arts' : 'science',
}))
const GROUPS = Array.from({ length: 6 }, (_, i) => ({ $uuid: `g${i}`, name: `Group${i}`, members: [{ member: { entity: `p${i % 2}` } }] }))
const RECORDS = { '@acme/person': PEOPLE, '@acme/group': GROUPS }

const QUERIES = {
  staff: { schema: '@acme/person', sort: 'name', queryable: { unit: { type: 'enum', options: ['arts', 'science'] } } },
  few: { schema: '@acme/person', sort: 'name', limit: 30 },
  groups: { schema: '@acme/group', where: { 'members.member.entity': ':slug' }, sort: 'name' },
}

const ACTIVE = { query: 'staff', as: 'people', where: { active: true }, limit: 24 }

let service
let seen
const last = () => seen.at(-1)
const names = (container) => [...container.querySelectorAll('li')].map((li) => li.textContent)
const settled = () => waitFor(() => expect(last().loading || last().loadingMore).toBe(false))

/** What a component got on one render, with how many records for short. */
const note = (got) => {
  seen.push({ ...got, n: got.records?.length ?? null })
  return got
}

/** Records answered as a records service answers them, keeping what each was asked. */
function records() {
  const state = { asked: [], fails: false, delay: 0 }
  state.resolve = async (request) => {
    state.asked.push(request)
    if (state.delay) await new Promise((done) => setTimeout(done, state.delay))
    if (state.fails) return { data: null, error: 'away' }
    const list = evaluateQuery(RECORDS[request.schema], request)
    return { data: request.whole ? list.map((r) => ({ $uuid: r.$uuid, brief: r, bio: `About ${r.name}` })) : list }
  }
  return state
}

/** The list a visitor meets: two choices, the records, and more of them. */
function People({ block, ...rest }) {
  const [unit, setUnit] = usePageState('unit', '')
  const { records: people, next, more } = note(useRecords({ block, key: 'people', where: unit ? { unit } : null, ...rest }))
  return (
    <>
      <button data-testid="science" onClick={() => setUnit('science')} />
      <button data-testid="arts" onClick={() => setUnit('arts')} />
      <button data-testid="all" onClick={() => setUnit('')} />
      <ul>{(people ?? []).map((p) => <li key={p.$uuid}><a href={p.$route}>{p.name}</a></li>)}</ul>
      {next && <button data-testid="more" onClick={more} />}
    </>
  )
}

/** The renderer's part: what the store has for the section, given to its component. */
function Section({ block, as: Component = People, ...rest }) {
  const meta = globalThis.uniweb.getComponentMeta(block.type)
  const store = block.website.entityStore
  const [late, setLate] = useState(null)
  const held = store.resolve(block, meta)
  useEffect(() => {
    if (held.status !== 'pending') return
    store.fetch(block, meta).then(({ data, errors }) => {
      block.dataError = errors
      setLate(data)
    })
  }, [block])
  const data = held.status === 'ready' ? held.data : late
  block.dataLoading = held.status === 'pending' && !data
  block.parsedContent.data = Object.fromEntries(Object.keys(meta.data).map((key) => [key, block.heldData[key] ?? data?.[key] ?? null]))
  return <Component block={block} {...rest} />
}

/** A site whose /people page holds one section for each fetch. */
function site(...fetches) {
  service = records()
  globalThis.uniweb = undefined
  const section = (fetch) => ({ type: 'People', content: null, params: fetch ? { fetch } : {}, ...(fetch?.section ?? {}) })
  const uniweb = createUniweb({
    config: { name: 'T', defaultLanguage: 'en', languages: ['en'], services: { records: '/_query/{locale}' }, queries: QUERIES },
    pages: [
      { route: '/people', title: 'People', sections: (fetches.length ? fetches : [ACTIVE]).map(section) },
      { route: '/other', title: 'Other', sections: [section({ query: 'staff', as: 'people', where: { unit: 'arts' }, limit: 5 })] },
      { route: '/people/:uuid', parent: '/people', isDynamic: true, paramName: 'uuid', title: 'Person', fetch: { query: 'staff', as: 'staff' }, sections: [section({ query: 'staff', as: 'people', current: 'exclude', limit: 5 })] },
    ],
  }, { default: { meta: { People: { data: { people: '@acme/person' } } }, capabilities: {} } }, [], { defaultFetcher: { resolve: (request) => service.resolve(request) } })
  const website = uniweb.activeWebsite
  website.setActivePage('/people')
  return { website, blocks: website.activePage.bodyBlocks, block: website.activePage.bodyBlocks[0] }
}

/** The section's own records in hand, as they are when a host drew the page. */
async function drawn(...fetches) {
  const at = site(...fetches)
  await at.website.entityStore.fetch(at.block, globalThis.uniweb.getComponentMeta('People'))
  service.asked.length = 0
  return at
}

beforeEach(() => {
  seen = []
})
afterEach(cleanup)

describe('the first view', () => {
  it('is what the section was given, in the server\'s HTML too, and asks nothing', async () => {
    const { block } = await drawn()
    expect((renderToStaticMarkup(<Section block={block} />).match(/<li>/g) || []).length).toBe(24)
    const { container } = render(<Section block={block} />)
    expect(names(container)).toHaveLength(24)
    expect(last()).toMatchObject({ n: 24, loading: false, error: null, next: true, loadingMore: false, moreError: null })
    expect(last().records).toBe(block.parsedContent.data.people)
    expect(service.asked).toEqual([])
  })

  it('says it is loading while the section waits for its own records, and why it has none', async () => {
    const { block } = site()
    render(<Section block={block} />)
    expect(last()).toMatchObject({ records: null, loading: true, next: false })
    await waitFor(() => expect(last().n).toBe(24))
    expect(last().loading).toBe(false)
    cleanup()

    const { block: other } = site()
    service.fails = true
    render(<Section block={other} />)
    await waitFor(() => expect(last().error).toBe('away'))
    expect(last()).toMatchObject({ records: null, loading: false })
  })

  it('with a choice already made, as an address may hold, keeps the given records until they are answered', async () => {
    const { block } = await drawn()
    const Chosen = () => {
      note(useRecords({ block, key: 'people', where: { unit: 'arts' } }))
      return null
    }
    renderToStaticMarkup(<Section block={block} as={Chosen} />)
    expect(last()).toMatchObject({ n: 24, loading: true, next: false })
    render(<Section block={block} as={Chosen} />)
    expect(last()).toMatchObject({ n: 24, loading: true })
    await settled()
    expect(last().records.every((p) => p.unit === 'arts')).toBe(true)
  })
})

describe('a choice', () => {
  it('asks the section\'s own fetch again: the query as saved, both conditions, and one more than it shows', async () => {
    const { block } = await drawn()
    const { container, getByTestId } = render(<Section block={block} />)
    fireEvent.click(getByTestId('science'))
    expect(last()).toMatchObject({ n: 24, loading: true }) // the list before stays
    await settled()
    expect(service.asked).toHaveLength(1)
    expect(service.asked[0]).toMatchObject({ query: 'staff', schema: '@acme/person', sort: 'name', narrow: { where: { and: [{ active: true }, { unit: 'science' }] }, limit: 25 } })
    expect(last()).toMatchObject({ n: 24, next: true })
    expect(last().records.every((p) => p.unit === 'science' && p.active)).toBe(true)
    expect(container.querySelector('a').getAttribute('href')).toBe('/people/p0')
  })

  it('with an order of the visitor\'s, in place of the fetch\'s', async () => {
    const { block } = await drawn()
    render(<Section block={block} sort="name desc" />)
    await settled()
    expect(last().records[0].name).toBe('Name198')
  })

  it('that nothing matches is `[]`, and one that failed is `null` and says why', async () => {
    const { block } = await drawn()
    let where
    const Pick = () => {
      const [value, setValue] = useState(null)
      where = setValue
      note(useRecords({ block, key: 'people', where: value }))
      return null
    }
    render(<Section block={block} as={Pick} />)
    act(() => where({ unit: 'law' }))
    await settled()
    expect(last()).toMatchObject({ records: [], error: null, next: false })
    service.fails = true
    await act(() => new Promise((done) => setTimeout(done, 260)))
    act(() => where({ unit: 'arts' }))
    await waitFor(() => expect(last().error).toBe('away'))
    expect(last()).toMatchObject({ records: null, loading: false, next: false, moreError: null })
    act(() => where({})) // says nothing: the first view again
    await waitFor(() => expect(last().n).toBe(24))
    expect(last().error).toBeNull()
  })

  it('⭐ nobody has made yet is an empty text, as a box and a list of choices hold it: the list opens whole', async () => {
    const { block } = await drawn()
    let choose
    const Filters = () => {
      const [{ unit, text, either }, set] = useState({ unit: '', text: '', either: '' })
      choose = set
      note(useRecords({ block, key: 'people', where: { unit, name: { contains: text }, or: [{ unit: either }, { name: either }] } }))
      return null
    }
    render(<Section block={block} as={Filters} />)
    expect(last()).toMatchObject({ n: 24, loading: false })
    expect(service.asked).toHaveLength(0)
    await act(() => new Promise((done) => setTimeout(done, 260)))
    act(() => choose({ unit: '', text: '003', either: 'arts' }))
    await settled()
    expect(service.asked.map((q) => q.narrow.where)).toEqual([
      { and: [{ active: true }, { name: { contains: '003' }, or: [{ unit: 'arts' }, { name: 'arts' }] }] },
    ])
    expect(last().records.map((p) => p.$uuid)).toEqual(['p3'])
  })

  it('of a field with no value is `null`, which is asked', async () => {
    const { block } = await drawn()
    render(<Section block={block} where={{ unit: null }} />)
    await settled()
    expect(service.asked[0].narrow.where).toEqual({ and: [{ active: true }, { unit: null }] })
    expect(last().records).toEqual([])
  })

  it('not made is `undefined`, and its part of the condition is left out', async () => {
    const { block } = await drawn()
    let choose
    const Filters = () => {
      const [{ unit, from, to, among }, set] = useState({})
      choose = set
      note(useRecords({ block, key: 'people', where: { unit, name: { gte: from, lte: to }, $uuid: { in: among } } }))
      return null
    }
    render(<Section block={block} as={Filters} />)
    expect(last()).toMatchObject({ n: 24, loading: false })
    const pick = async (choice) => {
      await act(() => new Promise((done) => setTimeout(done, 260)))
      act(() => choose(choice))
      await settled()
    }
    await pick({ unit: 'arts', to: 'Name004' })
    expect(service.asked).toHaveLength(1)
    expect(service.asked[0].narrow.where).toEqual({ and: [{ active: true }, { unit: 'arts', name: { lte: 'Name004' } }] })
    expect(last().records.map((p) => p.$uuid)).toEqual(['p1', 'p3'])
    await pick({ among: [] }) // chosen, and none: nothing matches
    expect(last().records).toEqual([])
    await pick({})
    expect(last().n).toBe(24)
    expect(service.asked).toHaveLength(2)
  })

  it('made again is answered from memory', async () => {
    const { block } = await drawn()
    const { getByTestId } = render(<Section block={block} />)
    for (const id of ['science', 'arts', 'science', 'all', 'arts']) {
      fireEvent.click(getByTestId(id))
      await settled()
    }
    expect(last().records[0].unit).toBe('arts')
    expect(service.asked).toHaveLength(2)
  })

  it('being typed asks for its first letter and its last word, and a late answer never replaces it', async () => {
    const { block } = await drawn()
    service.delay = 60
    let type
    const Typed = () => {
      const [text, setText] = useState('')
      type = setText
      note(useRecords({ block, key: 'people', where: text ? { name: { contains: text } } : null }))
      return null
    }
    render(<Section block={block} as={Typed} />)
    for (const text of ['N', 'Na', 'Nam', 'Name', 'Name0', 'Name01', 'Name012']) {
      act(() => type(text))
      await act(() => new Promise((done) => setTimeout(done, 20)))
    }
    expect(last().loading).toBe(true)
    await settled()
    expect(last().records.map((p) => p.name)).toEqual(['Name012'])
    expect(service.asked).toHaveLength(2)
  })

  it('on a person\'s own page still leaves that person out', async () => {
    const { website } = await drawn()
    website.setActivePage('/people/p4')
    const block = website.activePage.bodyBlocks[0]
    const { getByTestId } = render(<Section block={block} />)
    await waitFor(() => expect(last().n).toBe(5))
    fireEvent.click(getByTestId('science'))
    await settled()
    expect(last().records.map((p) => p.$uuid)).toEqual(['p0', 'p2', 'p6', 'p8', 'p10'])
    fireEvent.click(getByTestId('more'))
    await settled()
    expect(last().n).toBe(10)
    expect(last().records.map((p) => p.$uuid)).not.toContain('p4')
  })
})

describe('more of the list', () => {
  it('to its end, each record once, in a few questions', async () => {
    const { block } = await drawn()
    const { container, getByTestId, queryByTestId } = render(<Section block={block} />)
    const lengths = [24]
    while (queryByTestId('more')) {
      fireEvent.click(getByTestId('more'))
      await settled()
      lengths.push(last().n)
    }
    expect(lengths).toEqual([24, 48, 72, 96, 120, 144, 168, 180])
    expect(new Set(names(container)).size).toBe(180)
    expect(service.asked.map((q) => q.narrow.limit)).toEqual([49, 97, 193])
  })

  it('keeps the records it has while more are on their way, and a second press adds nothing', async () => {
    const { block } = await drawn()
    const { getByTestId } = render(<Section block={block} />)
    service.delay = 20
    fireEvent.click(getByTestId('more'))
    expect(last()).toMatchObject({ n: 24, loading: false, loadingMore: true })
    fireEvent.click(getByTestId('more'))
    await settled()
    expect(last().n).toBe(48)
  })

  it('that failed keeps the list and says why, and is asked again when pressed again', async () => {
    const { block } = await drawn()
    const { getByTestId } = render(<Section block={block} />)
    service.fails = true
    fireEvent.click(getByTestId('more'))
    await waitFor(() => expect(last().moreError).toBe('away'))
    expect(last()).toMatchObject({ n: 24, error: null, next: true, loadingMore: false })
    service.fails = false
    fireEvent.click(getByTestId('more'))
    await waitFor(() => expect(last().n).toBe(48))
    expect(last().moreError).toBeNull()
  })

  it('never past the query\'s own limit, and without asking whether there is', async () => {
    const { block } = await drawn({ query: 'few', as: 'people', limit: 20 })
    const { getByTestId, queryByTestId } = render(<Section block={block} />)
    fireEvent.click(getByTestId('more'))
    await settled()
    expect(last()).toMatchObject({ n: 30, next: false })
    cleanup()

    const { block: all } = await drawn({ query: 'few', as: 'people', limit: 30 })
    render(<Section block={all} />)
    expect(last()).toMatchObject({ n: 30, next: false })
    expect(queryByTestId('more')).toBeNull()
  })

  it('where the fetch takes everything, all of it is shown, or as many at a time as the component says', async () => {
    const { block } = await drawn({ query: 'staff', as: 'people' })
    render(<Section block={block} />)
    expect(last()).toMatchObject({ n: 200, next: false })
    cleanup()
    const { getByTestId } = render(<Section block={block} limit={150} />)
    expect(last()).toMatchObject({ n: 150, next: true })
    fireEvent.click(getByTestId('more'))
    expect(last()).toMatchObject({ n: 200, next: false })
    expect(service.asked).toEqual([])
  })
})

describe('for the visit', () => {
  it('Back finds the list as the visitor left it, whole at its first render', async () => {
    const { block } = await drawn()
    const { getByTestId } = render(<Section block={block} />)
    fireEvent.click(getByTestId('science'))
    await settled()
    fireEvent.click(getByTestId('more'))
    await settled()
    const asked = service.asked.length
    cleanup()
    seen = []
    render(<Section block={block} />)
    expect(seen[0]).toMatchObject({ n: 48, loading: false, next: true })
    expect(seen[0].records.every((p) => p.unit === 'science')).toBe(true)
    expect(service.asked).toHaveLength(asked)
  })

  it('another page\'s section drawn by the same component starts from its own records', async () => {
    const { website, block } = await drawn()
    let choose
    const Pick = ({ block: at }) => {
      const [where, setWhere] = useState(null)
      choose = setWhere
      note(useRecords({ block: at, key: 'people', where }))
      return null
    }
    const { rerender } = render(<Section block={block} as={Pick} />)
    act(() => choose({ unit: 'science' }))
    await settled()
    website.setActivePage('/other')
    const other = website.activePage.bodyBlocks[0]
    await website.entityStore.fetch(other, globalThis.uniweb.getComponentMeta('People'))
    service.delay = 20
    seen = []
    rerender(<Section block={other} as={Pick} />)
    // the choice is the component's, so it is asked of this list, whose own five stand until then
    expect(seen[0].records.map((p) => p.$uuid)).toEqual(['p1', 'p3', 'p5', 'p7', 'p9'])
    await settled()
    expect(last().records).toEqual([]) // no one here is in science
  })

  it('under StrictMode a choice is one list, whatever is asked twice', async () => {
    const { block } = await drawn()
    const { getByTestId } = render(<StrictMode><Section block={block} /></StrictMode>)
    fireEvent.click(getByTestId('science'))
    await settled()
    expect(last()).toMatchObject({ n: 24, next: true })
    expect(service.asked.length).toBeLessThanOrEqual(2)
  })
})

describe('entries written in the section', () => {
  const written = PEOPLE.slice(0, 6)
  const by = (block) => { block.heldData = { people: written } }

  it('are all there, so they are narrowed, ordered and paged where they are', async () => {
    const { block } = site(null)
    by(block)
    const { getByTestId } = render(<Section block={block} sort="name desc" limit={2} />)
    expect(last().records.map((p) => p.$uuid)).toEqual(['p5', 'p4'])
    fireEvent.click(getByTestId('arts'))
    await settled()
    expect(last()).toMatchObject({ n: 2, next: true })
    fireEvent.click(getByTestId('more'))
    expect(last().records.map((p) => p.$uuid)).toEqual(['p5', 'p3', 'p1'])
    expect(service.asked).toEqual([])
  })
})

describe('a static build\'s answer, left in the section', () => {
  const baked = (own, content = null) => ({ ...own, section: { content, parsedContent: { data: { people: PEOPLE.slice(0, 24) } } } })

  it('is the first view, and a choice is of the whole query', async () => {
    const { block } = site(baked({ query: 'staff', as: 'people', limit: 24 }))
    expect(block.heldData.people).toHaveLength(24)
    const { getByTestId } = render(<Section block={block} />)
    expect(last()).toMatchObject({ n: 24, next: true })
    expect(service.asked).toEqual([])
    fireEvent.click(getByTestId('arts'))
    await settled()
    expect(last()).toMatchObject({ n: 24, next: true }) // of 100, where the 24 held have 12
    fireEvent.click(getByTestId('all'))
    await settled()
    fireEvent.click(getByTestId('more'))
    await settled()
    expect(last().n).toBe(48)
  })

  it('CONTROL — what the author wrote under the key is still the value, whatever the fetch says', async () => {
    const block = { type: 'dataBlock', attrs: { tag: 'people', data: PEOPLE.slice(0, 4) } }
    const { block: at } = site({ query: 'staff', as: 'people', limit: 24, section: { content: { type: 'doc', content: [block] } } })
    expect(at.heldData.people).toHaveLength(4)
    const { getByTestId } = render(<Section block={at} />)
    fireEvent.click(getByTestId('arts'))
    await waitFor(() => expect(last().records.map((p) => p.$uuid)).toEqual(['p1', 'p3']))
    expect(service.asked).toEqual([])
  })
})

describe('one of the site\'s queries, by its name', () => {
  const Panel = (props) => {
    note(useRecords(props.from))
    return null
  }

  it('for a component no section fills: asked when it is drawn, linked, and paged', async () => {
    site()
    render(<Panel from={{ query: 'staff', where: { unit: 'arts' }, limit: 10 }} />)
    expect(last()).toMatchObject({ records: null, loading: true })
    await settled()
    expect(last()).toMatchObject({ n: 10, next: true })
    expect(last().records[0].$route).toBe('/people/p1')
    act(() => last().more())
    await settled()
    expect(last().n).toBe(20)
  })

  it('on a record\'s page, a query about that record is about it, and the page\'s own query is still its list', async () => {
    const { website } = site()
    website.setActivePage('/people/p1')
    render(<Panel from={{ query: 'groups' }} />)
    await settled()
    expect(last().records.map((g) => g.$uuid)).toEqual(['g1', 'g3', 'g5'])
    cleanup()
    render(<Panel from={{ query: 'staff', limit: 3 }} />)
    await settled()
    expect(last().n).toBe(3)
  })

  it('null asks nothing, as while a dialog is closed', async () => {
    site()
    const { rerender } = render(<Panel from={null} />)
    expect(last()).toMatchObject({ records: null, loading: false, error: null, next: false })
    act(() => last().more())
    expect(service.asked).toEqual([])
    rerender(<Panel from={{ query: 'staff', limit: 3 }} />)
    await settled()
    expect(last().n).toBe(3)
  })

  it('the site doesn\'t have is an error, not an empty list', async () => {
    site()
    service.resolve = async (request) => ({ data: null, error: `no "${request.query}"` })
    render(<Panel from={{ query: 'nope' }} />)
    await waitFor(() => expect(last().error).toBe('no "nope"'))
    expect(last().records).toBeNull()
  })
})

describe('a mistake is said where the component is written', () => {
  const quiet = (run) => {
    const error = console.error
    console.error = () => {}
    try { return run() } finally { console.error = error }
  }

  it('a section without its key, a key without its section, or neither and no query', async () => {
    const { block } = await drawn()
    const draw = (hook) => () => quiet(() => renderToStaticMarkup(<Section block={block} as={() => (hook(), null)} />))
    for (const hook of [useRecords, useQueryable, (from) => useWholeRecord(null, from)]) {
      expect(draw(() => hook({ key: 'people' }))).toThrow(/block, key/)
      expect(draw(() => hook({ block }))).toThrow(/block, key/)
      expect(draw(() => hook({ block, key: 'people' }))).not.toThrow()
    }
    expect(draw(() => useRecords({}))).toThrow(/block, key/)
  })

  it('a key its type doesn\'t declare, which would draw nothing on every site', async () => {
    const { block } = await drawn()
    const draw = (hook) => () => quiet(() => renderToStaticMarkup(<Section block={block} as={() => (hook(), null)} />))
    expect(draw(() => useRecords({ block, key: 'poeple' }))).toThrow(/People has no `poeple`/)
    expect(draw(() => useQueryable({ block, key: 'poeple' }))).toThrow(/People has no `poeple`/)
    expect(draw(() => useWholeRecord(null, { block, key: 'poeple' }))).toThrow(/People has no `poeple`/)
  })
})

describe('the hooks beside it, by the section\'s own key', () => {
  it('useQueryable: what the site lets a visitor filter on, whatever it calls the query', async () => {
    const { block } = await drawn()
    let got
    render(<Section block={block} as={() => { got = [useQueryable({ block, key: 'people' }), useQueryable({ query: 'staff' }), useQueryable('staff'), useQueryable(null)]; return null }} />)
    expect(got).toEqual([QUERIES.staff.queryable, QUERIES.staff.queryable, QUERIES.staff.queryable, null])
  })

  it('useWholeRecord: the record itself, by the query the section shows, narrowed or not', async () => {
    const { block } = await drawn()
    let got
    const Card = () => {
      got = useWholeRecord(block.parsedContent.data.people[1], { block, key: 'people' })
      return null
    }
    render(<Section block={block} as={Card} />)
    await waitFor(() => expect(got.data).not.toBeNull())
    expect(got).toMatchObject({ loading: false, error: null, data: { $uuid: 'p1', bio: 'About Name001' } })
    expect(service.asked).toHaveLength(1)
    expect(service.asked[0]).toMatchObject({ schema: '@acme/person', whole: true, narrow: { match: { $uuid: 'p1' } } })
  })
})
