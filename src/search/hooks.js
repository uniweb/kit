/**
 * React Hooks for Search
 *
 * Provides hooks for easily integrating search into React components.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { createSearchClient, loadSearchIndex } from './client.js'
import { useShortcut } from '../hooks/useShortcut.js'

/**
 * Hook to create and use a search client
 *
 * @param {Object} website - Website instance from @uniweb/core
 * @param {Object} options - Options passed to createSearchClient
 * @returns {Object} Search state and methods
 *
 * @example
 * function SearchComponent() {
 *   const { query, results, total, isLoading, error } = useSearch(website)
 *
 *   return (
 *     <div>
 *       <input onChange={e => query(e.target.value)} />
 *       {isLoading && <span>Searching...</span>}
 *       {total !== null && <span>Showing {results.length} of {total}</span>}
 *       {results.map(r => <SearchResult key={r.id} result={r} />)}
 *     </div>
 *   )
 * }
 */
export function useSearch(website, options = {}) {
  const { debounceMs = 150, ...clientOptions } = options

  const [results, setResults] = useState([])
  const [total, setTotal] = useState(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState(null)
  const [lastQuery, setLastQuery] = useState('')

  // Create search client (memoized)
  const client = useMemo(() => {
    if (!website) return null
    return createSearchClient(website, clientOptions)
  }, [website]) // eslint-disable-line react-hooks/exhaustive-deps

  // Track pending search for debounce/cancellation
  const pendingRef = useRef(null)
  const timeoutRef = useRef(null)

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current)
      }
    }
  }, [])

  /**
   * Execute a search query. `queryOptions` are `createSearchClient`'s: `limit`, and what to narrow
   * the search to, such as the records of one entity type (`{ schema: '@/person' }`).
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
      setResults([])
      setTotal(0)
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
          const { results: searchResults, total: matchTotal, error: failed = null } =
            await client.queryWithTotal(trimmed, queryOptions)

          // Skip if a newer search was started
          if (pendingRef.current !== searchId) {
            resolve([])
            return
          }

          setResults(searchResults)
          setTotal(matchTotal)
          setError(failed)
          setIsLoading(false)
          // Resolves with the ARRAY, unchanged — this hook's promise is a
          // published surface and the count is available as state instead.
          resolve(searchResults)
        } catch (err) {
          // Skip if a newer search was started
          if (pendingRef.current !== searchId) {
            resolve([])
            return
          }

          setError(err)
          setResults([])
          setTotal(null)
          setIsLoading(false)
          resolve([])
        }
      }, debounceMs)
    })
  }, [client, debounceMs])

  /**
   * Clear search results
   */
  const clear = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }
    pendingRef.current = null
    setResults([])
    setTotal(null)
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
    isLoading,
    error,
    lastQuery,
    isEnabled: client?.isEnabled() ?? false,

    // Actions
    query,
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
