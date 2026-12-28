/**
 * React Hooks for Search
 *
 * Provides hooks for easily integrating search into React components.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { createSearchClient, loadSearchIndex } from './client.js'
import { useShortcut } from '../hooks/useShortcut.js'

const NOTHING = { results: [], total: null, next: null }
const AT_REST = { loadingMore: false, moreError: null }

/**
 * The lists that `more` made longer, kept with the site for the visit, so a search its visitor comes
 * back to is as long as they left it.
 */
const lengthened = new WeakMap()

/** A search, with who answers it and where it was made: the page says which version of the docs it looks in. */
const nameOf = (client, website, text, options) =>
  JSON.stringify([client.getProviderName(), website.activePage?.route, website.getActiveLocale?.(), text, options])

/**
 * Hook to create and use a search client
 *
 * @param {Object} website - Website instance from @uniweb/core
 * @param {Object} options - Options passed to createSearchClient
 * @returns {Object} Search state and methods
 *
 * @example
 * function SearchComponent() {
 *   const { query, results, total, next, more, isLoading } = useSearch(website)
 *
 *   return (
 *     <div>
 *       <input onChange={e => query(e.target.value)} />
 *       {isLoading && <span>Searching...</span>}
 *       {total !== null && <span>Showing {results.length} of {total}</span>}
 *       {results.map(r => <SearchResult key={r.id} result={r} />)}
 *       {next && <button onClick={more}>More</button>}
 *     </div>
 *   )
 * }
 */
export function useSearch(website, options = {}) {
  const { debounceMs = 150, ...clientOptions } = options

  const [{ results, total, next }, setFound] = useState(NOTHING)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(null)
  const [{ loadingMore, moreError }, setFurther] = useState(AT_REST)
  const [lastQuery, setLastQuery] = useState('')

  // Create search client (memoized)
  const client = useMemo(() => {
    if (!website) return null
    return createSearchClient(website, clientOptions)
  }, [website]) // eslint-disable-line react-hooks/exhaustive-deps

  // Track pending search for debounce/cancellation
  const pendingRef = useRef(null)
  const timeoutRef = useRef(null)
  // The list being drawn, with the search that gave it, for `more` to go on with
  const listRef = useRef(null)

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
      }
    }
  }, [])

  /**
   * Execute a search query. `queryOptions` are `createSearchClient`'s: `limit`, what to narrow the
   * search to, such as the records of one entity type (`{ schema: '@/person' }`), and `offset`, for a
   * page of the results in place of the first ones.
   */
  const query = useCallback(async (searchQuery, queryOptions = {}) => {
    const trimmed = searchQuery?.trim() || ''
    setLastQuery(trimmed)

    // Clear pending timeout
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }

    // Empty query - clear results immediately, and let go of an answer still on its way: it would
    // otherwise land under a box that holds nothing.
    if (!trimmed) {
      pendingRef.current = null
      listRef.current = null
      setFound({ ...NOTHING, total: 0 })
      setFurther(AT_REST)
      setIsLoading(false)
      setError(null)
      return []
    }

    // Check if search is enabled
    if (!client?.isEnabled()) {
      setError(new Error('Search is not enabled'))
      return []
    }

    // Mark this search as pending
    const searchId = Symbol('search')
    pendingRef.current = searchId
    setFurther(AT_REST)

    // What `more` asks with too. A signal is for the one request.
    const { signal, ...narrowedTo } = queryOptions
    const search = { id: searchId, text: trimmed, options: narrowedTo, name: nameOf(client, website, trimmed, narrowedTo) }

    // A list they had made longer is there at once, so Back finds the page as tall as it was.
    const kept = lengthened.get(website)?.get(search.name)
    if (kept) {
      listRef.current = { ...search, ...kept }
      setFound(kept)
      setIsLoading(false)
      setError(null)
      return kept.results
    }

    // With nothing drawn, they are being looked for from now, not from when the typing pauses: a box
    // said "no results" of each word for as long as it was typed. Results that are drawn stand until
    // the search itself, since a box may hide them while it is loading.
    if (!listRef.current?.results.length) setIsLoading(true)

    // Debounce the actual search
    return new Promise((resolve) => {
      timeoutRef.current = setTimeout(async () => {
        // Skip if a newer search was started
        if (pendingRef.current !== searchId) {
          resolve([])
          return
        }

        setIsLoading(true)
        setError(null)

        try {
          const { error: failed = null, ...found } = await client.queryWithTotal(trimmed, queryOptions)

          // Skip if a newer search was started
          if (pendingRef.current !== searchId) {
            resolve([])
            return
          }

          listRef.current = { ...search, ...found }
          setFound(found)
          setError(failed)
          setIsLoading(false)
          // Resolves with the ARRAY, unchanged — this hook's promise is a
          // published surface and the count is available as state instead.
          resolve(found.results)
        } catch (err) {
          // Skip if a newer search was started
          if (pendingRef.current !== searchId) {
            resolve([])
            return
          }

          listRef.current = null
          setError(err)
          setFound(NOTHING)
          setIsLoading(false)
          resolve([])
        }
      }, debounceMs)
    })
  }, [website, client, debounceMs])

  /**
   * Show as many results again, after the ones drawn. It asks nothing after the last, while it is
   * already asking, or once other words have been typed. Where it couldn't have them, calling it again
   * tries again.
   */
  const more = useCallback(async () => {
    const list = listRef.current
    if (!list?.next || list.asking || pendingRef.current !== list.id) return

    list.asking = true
    setFurther({ loadingMore: true, moreError: null })
    const part = await client
      .queryWithTotal(list.text, { ...list.options, offset: list.next })
      .catch((err) => ({ error: err }))
    list.asking = false

    // Other words were typed meanwhile, and what they find is drawn in this list's place.
    if (pendingRef.current !== list.id) return
    if (part.error) {
      setFurther({ loadingMore: false, moreError: part.error })
      return
    }

    // ⭐ A result comes once. Where something was added above it since the first ones came, it moved
    // down the server's list, and this part begins with it.
    const drawn = new Set(list.results.map((result) => result.id).filter(Boolean))
    const found = {
      results: [...list.results, ...part.results.filter((result) => !drawn.has(result.id))],
      // Unknown once is unknown: where something was left out of one part, the server's count, which
      // another part repeats, is of more than what is drawn.
      total: list.total === null ? null : part.total,
      next: part.next,
    }
    listRef.current = { ...list, ...found }
    if (!lengthened.has(website)) lengthened.set(website, new Map())
    lengthened.get(website).set(list.name, found)
    setFound(found)
    setFurther(AT_REST)
  }, [website, client])

  /**
   * Clear search results
   */
  const clear = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }
    pendingRef.current = null
    listRef.current = null
    setFound(NOTHING)
    setFurther(AT_REST)
    setLastQuery('')
    setError(null)
    setIsLoading(false)
  }, [])

  /**
   * Preload the search index
   */
  const preload = useCallback(async () => {
    if (!client) return
    try {
      await client.preload()
    } catch (err) {
      console.warn('Failed to preload search index:', err)
    }
  }, [client])

  return {
    // State
    results,
    // How many matched before `limit` — the 47 in "showing 10 of 47".
    // `null` means the active provider cannot say, which is a normal state and
    // not an error: render the count conditionally, the results always.
    total,
    // Where the results after these begin, so there are more, or `null` after the last.
    next,
    isLoading,
    error,
    // The same two for `more`, whose results are added to the ones drawn.
    loadingMore,
    moreError,
    lastQuery,
    isEnabled: client?.isEnabled() ?? false,

    // Actions
    query,
    more,
    clear,
    preload,

    // Client access (for advanced use)
    client
  }
}

/**
 * Hook to load and access the raw search index
 *
 * Useful for custom search implementations or displaying index stats.
 *
 * @param {Object} website - Website instance
 * @param {Object} options - Options
 * @param {boolean} [options.autoLoad=true] - Automatically load on mount
 * @returns {Object} Index state and methods
 *
 * @example
 * function SearchStats() {
 *   const { index, isLoading } = useSearchIndex(website)
 *
 *   if (isLoading) return <span>Loading...</span>
 *   return <span>{index?.count || 0} searchable items</span>
 * }
 */
export function useSearchIndex(website, options = {}) {
  const { autoLoad = true } = options

  const [index, setIndex] = useState(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    if (!website?.isSearchEnabled()) {
      setError(new Error('Search is not enabled'))
      return null
    }

    setIsLoading(true)
    setError(null)

    try {
      const indexUrl = website.getSearchIndexUrl()
      const data = await loadSearchIndex(indexUrl)
      setIndex(data)
      setIsLoading(false)
      return data
    } catch (err) {
      setError(err)
      setIsLoading(false)
      return null
    }
  }, [website])

  // Auto-load on mount if enabled
  useEffect(() => {
    if (autoLoad && website?.isSearchEnabled()) {
      load()
    }
  }, [autoLoad, website, load])

  return {
    index,
    isLoading,
    error,
    isEnabled: website?.isSearchEnabled() ?? false,
    load,
    entries: index?.entries || [],
    count: index?.count || 0,
    locale: index?.locale || null
  }
}

/**
 * Hook for Cmd/Ctrl+K keyboard shortcut to open search.
 *
 * **Prefer `useShortcut` for new code.** This is a thin alias kept so existing
 * foundations keep working; it is the one place in kit that names a specific
 * key, and it does so only for back-compat. Which combo opens search is the
 * foundation's call, not kit's — `useShortcut('mod+k', open)` says the same
 * thing without implying the framework chose it.
 *
 * A wrapper rather than a second implementation, so the matching rules
 * (case-insensitive key, shift handling, typing-target policy) can only ever
 * have one behaviour.
 *
 * @param {Function|Object} callbacks - Either onOpen function, or { onOpen, onPreload }
 *
 * @example
 * // Simple usage
 * useSearchShortcut(() => setSearchOpen(true))
 *
 * // With preload
 * useSearchShortcut({
 *   onOpen: () => setSearchOpen(true),
 *   onPreload: () => search.preload()
 * })
 */
export function useSearchShortcut(callbacks) {
  const { onOpen, onPreload } = typeof callbacks === 'function'
    ? { onOpen: callbacks, onPreload: null }
    : callbacks

  const handler = useCallback(() => {
    onPreload?.()
    onOpen()
  }, [onOpen, onPreload])

  useShortcut('mod+k', handler)
}

/**
 * `useSearch`, plus handlers that PREFETCH the index when the visitor looks
 * about to search.
 *
 * Spread `prefetchProps` onto whatever opens search — a button, an input. It
 * fetches on hover, focus or touch instead of on mount, so a visitor who never
 * searches never downloads the index. Fetching happens once.
 *
 * ⛔ **"Prefetch", not "intent"** — this was `useSearchWithIntent` returning
 * `intentProps`, which reads as *semantic* search (understanding what the user
 * meant) and is the opposite of what it does. Nothing here interprets a query;
 * it decides WHEN to download. The rest of the API already said so —
 * `triggerPreload`, and `useSearchShortcut`'s `onPreload`.
 *
 * @param {Object} website - Website instance from @uniweb/core
 * @param {Object} options - Options passed to useSearch
 * @returns {Object} everything `useSearch` returns, plus `prefetchProps` (spread
 *   onto the element) and `triggerPreload` (to fire it yourself)
 *
 * @example
 * function SearchButton({ onClick }) {
 *   const { prefetchProps, triggerPreload } = useSearchPrefetch(website)
 *
 *   useSearchShortcut({
 *     onOpen: onClick,
 *     onPreload: triggerPreload,
 *   })
 *
 *   return (
 *     <button onClick={onClick} {...prefetchProps}>
 *       Search
 *     </button>
 *   )
 * }
 */
export function useSearchPrefetch(website, options = {}) {
  const search = useSearch(website, options)
  const hasPreloaded = useRef(false)

  const triggerPreload = useCallback(() => {
    if (hasPreloaded.current) return
    hasPreloaded.current = true
    search.preload()
  }, [search])

  // Spread onto the element that opens search — hovering it is the signal.
  const prefetchProps = useMemo(() => ({
    onMouseEnter: triggerPreload,
    onFocus: triggerPreload,
    onTouchStart: triggerPreload,
  }), [triggerPreload])

  return {
    ...search,
    triggerPreload,
    prefetchProps,
  }
}

export default useSearch
