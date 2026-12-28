/**
 * Search Client
 *
 * Resolves which provider serves a site's search, then delegates to it. The
 * site declares the provider; a component reads results the same way either
 * way — the same contract `content.data` gives data fetching, applied to search.
 *
 * Providers are loaded dynamically, so a site answered by a server endpoint
 * never downloads the local ranking engine, and a site on the local index never
 * downloads anything else.
 *
 * Resolution order:
 *   1. the HOST's offer             — `config.services.search` in the payload,
 *                                     read through `resolveService` → `endpoint`
 *   2. `site.yml  search.provider`  — the author's explicit choice, where the
 *                                     host does not offer search
 *   3. `'index'`                    — the free default, works on any host
 *
 * ⛔ Host tier SHIPPED. This block described it as "a future tier … deliberately
 * not invented here" until 2026-08-25, while `resolveService` was imported at
 * the top of this file and read ~100 lines below. The wire key is
 * `config.services.search`, resolved by `@uniweb/core/services` on the same
 * two-tier rule every site service uses (the host's offer first, then the
 * site's own).
 *
 * ⚠️ The first two tiers swapped on 2026-09-10: until then an authored
 * provider came first and outranked the host's offer (`authoredVeto` below).
 *
 * ⚠️ That stale sentence had a cost outside this repo. The hosting lane could
 * not tell from reading whether kit consumed the block, asked in a collab
 * channel, and the answer mattered: on the sync/link lane the framework emits
 * NO search index at all (removed 2026-08-01, `@uniweb/build`
 * `site/build-site-data.js`), so tier 3 requests a `search-index.json` that
 * nothing on that lane writes. A reader of this comment concluded the host tier
 * did not exist and the block was decoration; both halves were wrong.
 *
 * ⭐ So tier 3 is "the free default" only where something EMITS the index —
 * the bundle lane and any static host. It is not a universal fallback, and a
 * host that answers search at its own address must be declared for kit to
 * reach it.
 *
 * Provider contract (duck-typed, matching how the FetcherDispatcher treats
 * transports):
 *
 *   { query(text, opts) → Promise<SearchResult[] | { results, total?, next? }>,
 *     preload?() → Promise<void>,
 *     clearCache?() → void }
 *
 * `opts` has `limit`, and `offset` for a part after the first: where it begins in the list, counted
 * from the best. `next` is where the part after this one does. The parts put together are one list, in
 * one order, whatever their size, and a provider that gives no `next` has only the first.
 *
 * The result contract is `@uniweb/projections/search/result`'s, one shape for every lane that
 * answers search.
 */

import { emptyResult } from '@uniweb/projections/search/result'
import { resolveService } from '../utils/services.js'
import { readVersion } from '../utils/versions.js'

// Re-exported so existing importers of these keep working; they live with the
// provider that owns them now.
export { loadSearchIndex, clearSearchCache } from './providers/index-provider.js'

/**
 * Load a provider factory by name.
 *
 * Unknown names resolve to `null` rather than throwing, so a typo or a
 * foundation transport that failed to register degrades to the default instead
 * of taking down the site's search box — the same resilience the fetcher
 * dispatcher applies to a malformed transport.
 *
 * @param {string} name
 * @param {Object} transports - Foundation-supplied search transports
 * @returns {Promise<Function|null>}
 */
async function loadProviderFactory(name, transports) {
  if (name === 'index') {
    const mod = await import('./providers/index-provider.js')
    return mod.createIndexProvider
  }
  if (name === 'endpoint') {
    const mod = await import('./providers/endpoint-provider.js')
    return mod.createEndpointProvider
  }

  const transport = transports?.[name]
  if (transport && typeof transport.query === 'function') {
    return () => transport
  }
  if (transport) {
    console.warn(
      `[uniweb] Search transport "${name}" has no query(); falling back to the index provider.`
    )
  }
  return null
}

/**
 * Create a search client for a Website instance
 *
 * @param {Object} website - Website instance from @uniweb/core
 * @param {Object} options - Configuration options
 * @param {boolean} [options.useStorage=true] - Use localStorage caching (index provider)
 * @param {number} [options.defaultLimit=10] - Default result limit
 * @param {string} [options.provider] - Override the declared provider
 * @param {Object} [options.transports] - Named search transports from a foundation
 * @returns {Object} Search client with query method
 *
 * @example
 * const search = createSearchClient(website)
 * const results = await search.query('authentication')
 */
/**
 * Accept either provider return shape.
 *
 * A provider may return `SearchResult[]` or `{ results, total, next }`. Both are
 * valid and the array form is not deprecated: `transport.query` is a public
 * seam a third party implements, and its documented contract has always been
 * "returns results". Widening that to an envelope would break every custom
 * transport in the field to add a number most of them cannot supply.
 *
 * An array therefore means "no count offered" → `total: null`, which is exactly
 * what null is for here, and no part after this one → `next: null`. Our own two
 * providers return the envelope.
 */
function normalizeQueryResult(returned, offset) {
  if (Array.isArray(returned)) return { results: returned, total: null, next: null }
  const results = Array.isArray(returned?.results) ? returned.results : []
  const total = Number.isInteger(returned?.total) ? returned.total : null
  const next = Number.isInteger(returned?.next) && returned.next > offset ? returned.next : null
  return { results, total, next }
}

/**
 * A result list kept to a filter. Our providers apply it before their `limit`, so this changes
 * nothing for them; a foundation's transport doesn't know about it, and its count then describes a
 * set the reader isn't shown, so it goes.
 */
function keptTo(keep, answer) {
  if (!keep) return answer
  const results = answer.results.filter((result) => keep(result.route))
  return results.length === answer.results.length ? answer : { ...answer, results, total: null }
}

/** The answer to a search that asks nothing. */
const nothing = () => ({ results: [], total: 0, next: null })

/**
 * The searches that an older version of the docs had no match for, and the latest answered in its
 * place: the rest of their results come from the latest too. Kept with the site, since a search box
 * drawn again, as after Back, has a client of its own.
 */
const latestInstead = new WeakMap()

export function createSearchClient(website, options = {}) {
  const {
    defaultLimit = 10,
    provider: providerOverride,
    transports,
    ...providerOptions
  } = options

  // ⭐ An entity's result is called what the page about it is: the foundation names it here, in the
  // browser (`Website#entityPreview`), from the entity's own fields, which a result carries as `item`.
  // What answered the search may have had no foundation to ask, as a host's worker or a backend has
  // none, and called the entity by its file's name, by one field of several, or nothing.
  //
  // ⭐ A title that already says all of it stays: whoever gave it had the entity whole, while an index's
  // `item` leaves out a long field and a few names of ours (`pickDisplayFields`, @uniweb/projections).
  // ⛔ In kit 1.8.16 the title made here always won, so "BIO-101 Cells" was shown as "Cells" where the
  // course's code was its `id`; and a type that says nothing was named by its `name`, over the title a
  // foundation's own search had given. With a core that lacks the method, every result keeps its title.
  const titled = (answer) => ({
    ...answer,
    results: answer.results.map((result) => {
      const title = result.item && website.entityPreview?.(result.item, result.group)?.title
      const said = String(result.title ?? '').split(' ')
      return title && !title.split(' ').every((word) => said.includes(word)) ? { ...result, title, pageTitle: title } : result
    }),
  })

  const searchConfig = website.getSearchConfig?.() || {}

  // Where search is answered: the host's `services.search` when it offers it,
  // else the site's own `search.endpoint`, else nothing. Same rule every site
  // service resolves by — and core's, so the ADDRESS moves for every foundation.
  const service = resolveService(website, 'search')

  // The AUTHORED provider, read from config rather than from getSearchConfig(),
  // which fills in 'index' before kit sees it (core/website.js). That default
  // would make "the author chose index" and "the author said nothing"
  // indistinguishable — and the difference is precisely what decides whether a
  // host's offer applies. An author who picked a provider means it where the host
  // does not offer search; one who picked nothing gets whatever the host serves, and the local index if the
  // host serves none.
  const authoredProvider = website?.config?.search?.provider

  // ⛔ …BUT AN AUTHORED `index` IS NOT A CHOICE, IT IS THE DEFAULT SPELLED OUT.
  // `getSearchConfig()` fills `provider: 'index'` when the author said nothing,
  // and `docs/authoring/search.md` shows it in its options block labelled
  // "default" — so a site that copied that block to set `include:` or
  // `exclude:` carries it without having decided anything.
  //
  // Treating it as a veto pinned exactly those sites to the local index. On a
  // host-served site that index does not exist (the build stops emitting one on
  // that lane), so an ENTITLED site — one whose host does offer search — drew a
  // box, queried `search-index.json`, and got a 404. They had bought the
  // feature and could not use it.
  //
  // ⇒ An authored `index` no longer outranks a host's offer — and since
  // 2026-09-10 no other authored provider does either (below).
  //
  // ⚠️ This removes one thing an author could previously express — "use the
  // local index even though my host offers search". On a host-served lane that
  // preference resolves to a 404 either way, and on a static host `source` is
  // never 'host' so this branch cannot fire and the local index is untouched.
  //
  // ⛔ REACHES NEW AND REBUILT FOUNDATIONS ONLY. A foundation bundles its own
  // frozen copy of this file, so an already-published one keeps the old
  // precedence. Unlike the host-decline check — which lives in `@uniweb/core`
  // precisely so the runtime carries it to every foundation regardless of age —
  // provider selection is kit's, and frozen kit reads `website.config` directly.
  // There is no honest core-side fix: it would mean rewriting authored config
  // to steer a consumer's branch.
  // ⛔ AND NO AUTHORED PROVIDER OUTRANKS A HOST'S OFFER — `endpoint` and a
  // foundation transport included, since 2026-09-10. Where the host offers
  // search it is the authority on what the site is given, and `resolveService`
  // already hands back its address; an author's choice of provider applies only
  // where the host does not offer search.
  // ⚠️ Kit-side, so it reaches rebuilt foundations only: an already-published
  // one still lets an authored transport win here. The address itself is
  // core's, and moves for every foundation.
  const hostOffers = service.source === 'host' && Boolean(service.url)
  const authoredVeto =
    !hostOffers && authoredProvider && authoredProvider !== 'index' ? authoredProvider : null

  // ⛔ THE HOST ANSWERED AND DECLINED. `resolveService` returns
  // `{ url: null, source: 'host' }` when a host declares the service NAME
  // while offering no address — the decline shape `@uniweb/core/services`
  // documents ("absence is a behavioural decision rather than a message").
  //
  // Falling through to `'index'` here would be wrong twice: the host has said
  // it does not serve search, and on a host-served lane the framework emits no
  // index to fall back to, so the fallback resolves to a 404. Draw nothing
  // instead — `isEnabled()` reports false and `query()` returns empty without
  // a request.
  //
  // ⚠️ Only a DECLINE does this. `source: null` — nobody declared the service
  // at all — still means `'index'`, which is correct and is the static-host
  // path: there the build DOES emit the index.
  //
  // ⛔ DO NOT ADD A FALLBACK THAT FIRES ON THIS SHAPE. The contract, settled
  // with a host implementation 2026-08-25: **a host that OFFERS a service must
  // declare it WITH an address** — offered is `{endpoint}`, declined is `{}`.
  // Routing `{}` to `endpoint-provider`'s `DEFAULT_ENDPOINT` looks like a free
  // saving and makes an offered service indistinguishable from a declined one:
  // no search box, no error, nothing to grep for.
  //
  // ⭐ A site's own declaration still works where the host does not offer
  // search — `resolveService` answers with `source: 'site'` then — so an
  // operator running self-hosted search on a host that does not sell it is
  // untouched. Pinned in
  // `tests/search-host-decline.test.js`; that is the case worth re-running if
  // this branch is ever edited, because the headline case never breaks.
  const hostDeclined = service.source === 'host' && !service.url

  const declared =
    providerOverride ||
    authoredVeto ||
    (service.source === 'host' ? 'endpoint' : 'index')

  // One in-flight resolution shared by every caller.
  let providerPromise = null
  let activeName = declared

  async function getProvider() {
    if (providerPromise) return providerPromise

    providerPromise = (async () => {
      let factory = await loadProviderFactory(declared, transports)

      if (!factory) {
        if (declared !== 'index') {
          console.warn(
            `[uniweb] Unknown search provider "${declared}"; falling back to the index provider.`
          )
        }
        const mod = await import('./providers/index-provider.js')
        factory = mod.createIndexProvider
        activeName = 'index'
      }

      // `service.url` is already joined to the base; the endpoint provider
      // joins again, which is a no-op because the join is idempotent. Falls
      // back to the raw authored value, and to the provider's own default when
      // an author selects `endpoint` without naming one.
      return factory(website, {
        ...providerOptions,
        endpoint: service.url || searchConfig.endpoint,
      })
    })()

    return providerPromise
  }

  /**
   * The local index, for a search whose provider failed.
   *
   * A site that moves off a host serving search still has an index emitted at
   * build, so this is usually a working answer rather than a consolation prize.
   * Standalone-first means the degraded path is part of the design.
   *
   * @param {Error} err
   * @returns {Promise<Object|null>}
   */
  async function fallbackToIndex(err) {
    if (activeName === 'index') return null
    console.warn(
      `[uniweb] Search provider "${activeName}" failed (${err?.message}); trying the local index.`
    )
    try {
      const mod = await import('./providers/index-provider.js')
      return mod.createIndexProvider(website, providerOptions)
    } catch {
      return null
    }
  }

  return {
    /**
     * Check if search is enabled.
     *
     * Two independent ways it is off, and a caller needs neither to tell them
     * apart: the SITE disabled it (`search: false` / `search: { enabled:
     * false }`), or the HOST declared the service and offered no address.
     * Either way a foundation draws no search UI.
     *
     * ⚠️ **`&& !hostDeclined` looks redundant and is not.** A real `Website`
     * folds the decline into `isSearchEnabled()` itself, so against one the
     * second operand cannot change the answer — but this client accepts
     * anything website-SHAPED, and a duck-typed object (the editor's preview,
     * a test's fixture) carries whatever `isSearchEnabled` it was given.
     * `tests/search-host-decline.test.js` pins that contract: its fixture
     * returns `true` unconditionally, and the decline still has to hold.
     * ⛔ Removed as dead code 2026-09-10, restored the same day when those
     * tests failed. The redundancy is the point — this resolves the tiers
     * itself rather than trusting its receiver to have done it.
     *
     * ⛔ Deliberately no reason string. Which services a site is provisioned
     * for is not a visitor's business and could not be localized from a public
     * package anyway — the rule `@uniweb/core/services` states at length.
     *
     * @returns {boolean}
     */
    isEnabled() {
      return website.isSearchEnabled() && !hostDeclined
    },

    /**
     * Name of the provider serving results. Reflects the active provider, so
     * after a fallback it reports `index` rather than what was declared.
     * @returns {string}
     */
    getProviderName() {
      return activeName
    },

    /**
     * Get the search index URL
     * @returns {string}
     */
    getIndexUrl() {
      return website.getSearchIndexUrl()
    },

    /**
     * Get search configuration
     * @returns {Object}
     */
    getConfig() {
      return website.getSearchConfig()
    },

    /**
     * Perform a search query.
     *
     * @param {string} query - Search query
     * @param {Object} queryOptions - Query options
     * @param {number} [queryOptions.limit] - Maximum results
     * @param {number} [queryOptions.offset] - Where to begin in the list, counted from the best: for the
     *   results after the first ones, the `next` that `queryWithTotal` gave
     * @param {string} [queryOptions.schema] - Only records of one entity type, named as a
     *   foundation names it elsewhere: `'@/person'`, `'@std/article'`
     * @param {string} [queryOptions.route] - Only one page and what is under it: `'/docs'`
     * @param {string} [queryOptions.type] - Only one kind of result: 'page', 'section' or 'record'
     * @param {AbortSignal} [queryOptions.signal] - Cancel an in-flight query
     * @returns {Promise<Array>} Search results
     */
    async query(query, queryOptions = {}) {
      return (await this.queryWithTotal(query, queryOptions)).results
    },

    /**
     * The same query, plus how many matched, and where the results after these begin.
     *
     * Exists because `query()` returns an array and a count cannot ride on one
     * without being silently dropped by `.slice()`/`.filter()`/spread — and
     * `query()` is a published surface returning `SearchResult[]`, so widening
     * its return would break every foundation iterating it.
     *
     * **`total` is the match count BEFORE `limit`** — the 47 in "showing 10 of
     * 47". It is `null` when unknowable, and null is a real answer rather than
     * a failure: a provider-optional field in the same sense as `matches` or
     * `item` on a result. Whether a count arrives is a DEPLOYMENT fact — the
     * local index always knows it, an endpoint knows it only if it says so —
     * so a UI must render the count conditionally and the bare result list
     * unconditionally.
     *
     * ⚠️ `total >= results.length` is NOT guaranteed to be checkable: a
     * provider reporting a count for a set we then filtered locally reports
     * null instead, precisely so the two numbers are never inconsistent.
     *
     * **`next` is the `offset` of the results after these, or null after the last.** The provider says
     * it, never a sum made here: a search server that takes no `offset` gives none, however many it
     * counts, and asked for a later part it would give the first again.
     *
     * A search that failed answers with no results and its `error`, since a search box never throws at
     * a visitor, and "nothing found" isn't true of it.
     *
     * @returns {Promise<{results: Array, total: number|null, next: number|null, error?: Error}>}
     */
    async queryWithTotal(query, queryOptions = {}) {
      const { limit = defaultLimit, schema, type, route, signal } = queryOptions
      const offset = Math.max(0, Math.trunc(queryOptions.offset) || 0)

      const trimmed = query?.trim()
      if (!trimmed) return nothing()

      if (!website.isSearchEnabled()) {
        // ⭐ SILENT WHEN THE HOST DECLINED, loud when the author switched it
        // off. Not-provisioned is not a mistake — a visitor's console should
        // carry no warning about a service the site was never sold — while
        // `search: false` beside a search box IS worth naming.
        //
        // ⛔ The warn was unconditional until 2026-09-10, which DEFEATED the
        // silence promised below: against a real `Website` the decline is
        // already folded into `isSearchEnabled()`, so this branch fired first
        // and warned, and the `hostDeclined` return never ran. The two are not
        // interchangeable — that one still guards a duck-typed website — so
        // only the WARNING became tier-aware.
        if (!hostDeclined) console.warn('Search is not enabled for this site')
        return nothing()
      }

      // The host declared the service and offered no address. Return empty
      // rather than requesting anything — the alternative is a fetch whose
      // answer is already known. Reached when `isSearchEnabled()` above did not
      // account for the decline, i.e. any website that is not a real `Website`.
      if (hostDeclined) return nothing()

      // ⭐ A search keeps to the version being read, for every foundation. With no match there, on
      // an older version, it answers from the latest: an index may hold no older versions at all,
      // and a reader looking for something added since is better off finding it.
      const version = readVersion(website, website.activePage?.route)
      const keptIn = async (provider, keep) => {
        const returned = await provider.query(trimmed, { limit, offset, schema, type, route, signal, keep })
        return titled(keptTo(keep, normalizeQueryResult(returned, offset)))
      }
      const ask = async (provider) => {
        if (!version.isOlderVersion) return keptIn(provider, version.hasVersions ? version.holds : undefined)
        // Which of the two answers is settled by the first results, and the rest follow it.
        const search = JSON.stringify([version.currentVersion.route, website.getActiveLocale(), trimmed, schema, type, route])
        if (!latestInstead.has(website)) latestInstead.set(website, new Set())
        const latest = latestInstead.get(website)
        if (!offset) {
          const answer = await keptIn(provider, version.holds)
          if (answer.results.length) {
            latest.delete(search)
            return answer
          }
          latest.add(search)
        }
        return keptIn(provider, latest.has(search) ? version.isInLatest : version.holds)
      }

      try {
        return await ask(await getProvider())
      } catch (err) {
        // An aborted query is a caller decision, not a provider failure.
        if (err?.name === 'AbortError') throw err

        // ⛔ The index has a list of its own, so the rest of a server's never comes from it. The results
        // before these stand, and the same part can be asked for again.
        const fallback = offset ? null : await fallbackToIndex(err)
        if (!fallback) {
          console.warn(`[uniweb] Search failed: ${err?.message}`)
          return { results: [], total: null, next: null, error: err }
        }
        try {
          const answer = await ask(fallback)
          // ⭐ It takes the provider's place only once it has answered. A host that answers search
          // writes no index, and until 2026-12-28 one request that failed there left every later search
          // of the visit asking for a file that doesn't exist.
          activeName = 'index'
          providerPromise = Promise.resolve(fallback)
          return answer
        } catch (fallbackErr) {
          console.warn(`[uniweb] Search fallback failed: ${fallbackErr?.message}`)
          return { results: [], total: null, next: null, error: err }
        }
      }
    },

    /**
     * Preload whatever the provider needs to answer quickly.
     * A no-op for providers with nothing to warm.
     * @returns {Promise<void>}
     */
    async preload() {
      if (!website.isSearchEnabled()) return
      try {
        const provider = await getProvider()
        await provider.preload?.()
      } catch (err) {
        // Preloading is an optimization; failing it must not surface to a user.
        console.warn(`[uniweb] Search preload failed: ${err?.message}`)
      }
    },

    /**
     * Clear the provider's cache, if it keeps one.
     */
    clearCache() {
      if (!providerPromise) return
      providerPromise.then(p => p.clearCache?.()).catch(() => {})
    }
  }
}

export { emptyResult }
export default createSearchClient
