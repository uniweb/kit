/**
 * useRecords — a section's records, narrowed by what its visitor chooses.
 *
 * A list too long to load whole comes to its section a page at a time: 24 people of 7,000. When a visitor
 * picks a faculty, the people to show are among the 7,000 and not among the 24, so the section has to ask
 * for them. This asks its own fetch again, narrowed further, and goes on past the first page.
 *
 * ```jsx
 * export default function People({ content, block }) {
 *   const [unit, setUnit] = usePageState('unit', '')
 *   const [name, setName] = usePageState('name', '')
 *   const { records, loading, next, more } = useRecords({
 *     block,
 *     key: 'people',                                             // content.data.people
 *     where: { 'unit.entity': unit, name: { contains: name } },  // what the visitor chose
 *   })
 *   …
 * }
 * ```
 *
 * ⭐ THE AUTHOR'S CHOICES ARE ITS BOUNDS. The query is asked as saved, the visitor's `where` joins the
 * fetch's own and their `sort` takes the place of its, so a section showing active people never shows
 * another. The fetch's `limit` is how many it shows at a time.
 *
 * ⭐ THE FIRST VIEW ASKS NOTHING: until a visitor chooses, `records` are the ones the section was given,
 * which are in the page's HTML. A choice is always asked of the host, even where the section holds every
 * record, since a condition may name what a card doesn't hold and the cards alone would answer "none".
 *
 * ⭐ THE NEXT PAGE IS A LONGER LIST, not the piece after this one: one record more than it will show, which
 * says whether any are left, and twice as many as it holds, so a long scroll takes few questions. The
 * records service's cursor would send less, but it gives none for a sorted list drawn from two sources, and
 * that list would end after its first page with nothing to say so.
 *
 * What a visitor chose is the component's to keep: `usePageState` keeps it through Back. How far they went
 * is kept here, so a list they return to is as long as they left it.
 *
 * @module @uniweb/kit/hooks/useRecords
 */

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { evaluateQuery } from '@uniweb/core'
import { queryByName, sectionKey } from '../utils/section-key.js'

/** A choice made this soon after another is still being made, as a word being typed is. */
const PAUSE_MS = 250

/** How far a visitor went in each list, kept with its section, or its page, for the visit. */
const reached = new WeakMap()

const NOTHING = { records: null, next: false }

/**
 * @param {Object|null} from - which records, and what the visitor chose. Pass null to ask nothing, as while
 *   a dialog is closed.
 * @param {Object} [from.block] - the section, with `key`: one of the keys its type declares
 * @param {string} [from.key]
 * @param {string} [from.query] - in their place, one of the site's queries by its name, for a component no
 *   section fills. Nothing of it is in the page's HTML, so a section's main list comes from its key.
 * @param {Object|null} [from.where] - the visitor's condition, as a query's `where`. A part not chosen is
 *   `undefined`, or an empty text
 * @param {string|null} [from.sort] - their order, as a query's `sort`
 * @param {number} [from.limit] - how many at a time, where the section's fetch doesn't say
 * @returns {{ records: Object[]|null, loading: boolean, error: string|null, next: boolean,
 *   more: () => void, loadingMore: boolean, moreError: string|null }} `records` is null while there is
 *   nothing to show, and `[]` when nothing matches. While `loading`, they are the ones from before
 */
export function useRecords(from) {
  const { block = null, key, query, where, sort, limit } = from ?? {}
  const ofSection = Boolean(block && key)
  if (from && !ofSection && !query) {
    throw new Error('useRecords needs { block, key }, for a key the section declares, or { query }, for one of the site’s queries')
  }
  const name = ofSection ? key : query
  const { website, section, meta, cfg = null } = !from ? {} : ofSection ? sectionKey(block, key) : queryByName(query)

  // What the section was given: everything, or as many as its fetch takes.
  const given = ofSection ? (block.parsedContent?.data?.[key] ?? null) : undefined
  const cut = cfg?.narrow?.limit
  const size = cut ?? (limit > 0 ? limit : null)

  // A list is its question. Another section, or another page's record, is another list.
  const list = JSON.stringify([name, cfg, size])
  const [choice, choosing] = useSettled({ where: said(where) ?? null, sort: sort || null }, list)
  const chosen = Boolean(choice.where || choice.sort)
  const id = list + JSON.stringify(choice)

  const holder = block ?? section?.page ?? website
  const { shown, asked } = reached.get(holder)?.get(id) ?? { shown: size, asked: size }
  const chose = { key: name, ...choice, limit: asked ? asked + 1 : undefined }

  const [, tick] = useReducer((n) => n + 1, 0)
  const [landed, land] = useState(null)
  const answer = landed?.id === id && landed.asked === asked ? landed : null

  // The records to show, or null while their answer is out.
  const view = useMemo(() => {
    let records
    // Nothing fills the key from a query: what is there was written in the section, and all of it is here.
    if (!cfg) records = chosen && Array.isArray(given) ? evaluateQuery(given, choice, { locale: website?.getActiveLocale?.() ?? null }) : (given ?? null)
    else if (given !== undefined && !chosen && (!cut || shown === cut)) records = given
    else {
      const held = website.entityStore.resolve(section, meta, chose)
      records = held.status === 'ready' ? (held.data[name] ?? null) : answer?.records
      if (records === undefined) return null
    }
    if (!Array.isArray(records) || !shown) return { records, next: false }
    // As many as the fetch takes, and no word of whether that was all of them.
    const mayBeAll = records === given && cut === shown
    return {
      records: records.length > shown ? records.slice(0, shown) : records,
      next: (records.length > shown || (mayBeAll && records.length === shown)) && !(cfg?.limit <= shown),
    }
  }, [id, shown, asked, given, answer])

  const failed = answer?.error ?? null
  const waiting = !view && !failed

  useEffect(() => {
    if (!waiting) return undefined
    const controller = new AbortController()
    website.entityStore.fetch(section, meta, { signal: controller.signal, chose }).then(({ data, errors }) => {
      if (controller.signal.aborted) return
      const error = errors?.[name] ?? null
      land({ id, asked, error, records: error ? undefined : (data?.[name] ?? null) })
    })
    return () => controller.abort()
  }, [waiting, id, asked])

  // While an answer is out, the list before it stays, so the page doesn't jump.
  const last = useRef(null)
  if (view) last.current = { list, id, view }
  const before = last.current?.list === list ? last.current : null
  const longer = before?.id === id
  const lost = failed !== null && !longer
  const { records, next } = lost ? NOTHING : (before?.view ?? { ...NOTHING, records: given ?? null })

  const more = useCallback(() => {
    if (!next || waiting || choosing) return
    // One that failed is asked again.
    if (failed) {
      land(null)
      return
    }
    const to = shown + size
    if (!reached.has(holder)) reached.set(holder, new Map())
    reached.get(holder).set(id, { shown: to, asked: to > asked ? Math.max(to, asked * 2) : asked })
    tick()
  }, [next, waiting, choosing, failed, holder, id, shown, asked, size])

  return {
    records,
    loading: choosing || (waiting && !longer) || Boolean(cfg && given === null && !chosen && block.dataLoading),
    error: lost ? failed : ((given === null && !chosen && block?.dataError?.[key]) || null),
    next,
    more,
    loadingMore: waiting && longer,
    moreError: longer ? failed : null,
  }
}

/**
 * What a condition says. A part with no value, as a choice not made is, is left out, and so is one with
 * nothing left in it, as a query's own clause is when its `:slug` has no value. So each filter of a list is
 * one line of `where`, chosen or not.
 *
 * ⭐ No value is `undefined` or an empty text, which is what a box nobody typed in holds and what a list of
 * choices has for "all". The query language counts an empty text as none too, and has no condition for it: a
 * `contains` of one matches nothing, so the list would open empty. `null` is a condition, for a field with no
 * value, and so is an empty list the caller wrote, `{ in: [] }`, which matches nothing.
 */
function said(part) {
  if (part === '') return undefined
  if (!part || typeof part !== 'object') return part
  const kept = Object.entries(part).map(([name, value]) => [name, said(value)]).filter(([, value]) => value !== undefined)
  if (Array.isArray(part)) return kept.length || !part.length ? kept.map(([, value]) => value) : undefined
  return kept.length ? Object.fromEntries(kept) : undefined
}

/**
 * A choice once it stands: at once when it comes alone, and after a pause when others follow it quickly, so
 * a word being typed isn't a question for each letter.
 *
 * @param {{ where: Object|null, sort: string|null }} value
 * @param {string} list - the list it is a choice of: another list's is taken as it is, with nothing to wait for
 * @returns {[Object, boolean]} the choice to ask, and whether a newer one is still being made
 */
function useSettled(value, list) {
  const id = JSON.stringify(value)
  const [settled, settle] = useState({ id, value, list })
  const changedAt = useRef(0)
  const another = settled.list !== list
  if (another) settle({ id, value, list })

  useEffect(() => {
    if (id === settled.id) return undefined
    const alone = Date.now() - changedAt.current >= PAUSE_MS
    changedAt.current = Date.now()
    if (alone) {
      settle({ id, value, list })
      return undefined
    }
    const timer = setTimeout(() => settle({ id, value, list }), PAUSE_MS)
    return () => clearTimeout(timer)
  }, [id])

  return another ? [value, false] : [settled.value, id !== settled.id]
}

export default useRecords
