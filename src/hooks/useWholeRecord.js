/**
 * useWholeRecord — the whole of a record whose query delivers less of it.
 *
 * A query's list carries briefs — a static site's compiled list, a host's records
 * service — and an external query that declares `record:` has its own request for
 * one. The whole record, as stored, lives at its own address. This hook fetches that
 * record on demand, from the source the query's declaration picks:
 *
 *   - a query over `records/{schema}/` — the per-record file the build emits for
 *     every record (only for a query with `deferred:`, since retired, until 2026-09-27);
 *   - a host's records service — the query's question narrowed to the record,
 *     asked `whole`;
 *   - an external query — its `record:` request, `{slug}` substituted.
 *
 * It was `useEntityDetail` until 2026-09-14 [Diego]: a component holds a record a
 * query delivered, not a stored entity, and what the hook returns is that record
 * whole — as the records service's question asks for it, with `whole`.
 *
 * On a parametric page the page's own record is already asked from that same
 * source (entity-store auto-injection). This hook is for the elsewhere case —
 * a hover-card preview, a modal that opens an article body, a related-items
 * strip that wants summaries everywhere except the one being highlighted.
 *
 * Returns `{ data, error, loading }` like `useFetched`, `data` being the record. Shares the
 * same cache. Pass null/undefined to skip without subscribing.
 *
 * @example
 * function ArticleCard({ article, block }) {
 *   const [open, setOpen] = useState(false)
 *   const { data: full, loading } = useWholeRecord(open ? article : null, {
 *     block, key: 'articles',   // the section's own key: a site may call its query anything
 *   })
 *   return (
 *     <div>
 *       <h3>{article.title}</h3>
 *       <p>{article.excerpt}</p>
 *       <button onClick={() => setOpen(true)}>Read more</button>
 *       {open && (loading ? <Spinner /> : <ArticleBody html={full.body} />)}
 *     </div>
 *   )
 * }
 */

import { getUniweb, resolveFetchConfigs, buildDetailConfig, routeParamValue, routeFieldOf } from '@uniweb/core'
import { useFetched } from './useFetched.js'
import { sectionKey } from '../utils/section-key.js'

/**
 * @param {Object|null} record - A record a query delivered. Pass null/undefined to
 *   skip the fetch.
 * @param {Object} options - which query it came from, which says where its records
 *   live and what its source for one of them is
 * @param {Object} [options.block] - the section showing it, with `key`: the declared key
 *   it came under
 * @param {string} [options.key]
 * @param {string} [options.query] - in their place, the query's name (e.g., 'articles')
 * @param {string} [options.param] - The record field a detail address is
 *   built on. Defaults to the param of the page that shows one record of this
 *   query (`website.recordPageFor`), else `slug`.
 * @returns {{ data: Object|null, error: string|null, loading: boolean }}
 */
export function useWholeRecord(record, options = {}) {
  const { query, block, key, param } = options ?? {}
  const ofSection = Boolean(block || key)
  const from = ofSection ? sectionKey(block, key).cfg : null
  const request = buildDetailRequest(record, query, { param, from })
  const result = useFetched(request)

  // No separate source for one record — an external query with no `record:`, or an
  // entry written in the section — so the record the caller already holds is all
  // there is. Returning it beats `null`, which would make every caller null-check a
  // case that cannot fail. `useFetched` is still called above — unconditionally, as
  // the rules of hooks require — and simply skips on a null request.
  if (record && (query || ofSection) && !request) {
    return { data: record, error: null, loading: false }
  }
  // ⭐ ONE RECORD, WHATEVER THE SOURCE ANSWERS. A per-record file is the record; the records
  // service answers every question with a list, here of one, or of none when its query no longer
  // holds the record. ⛔ Until 2026-12-27 that list was returned as it came, so on a hosted site
  // `data.body` was undefined and a preview showed nothing.
  return Array.isArray(result.data) ? { ...result, data: result.data[0] ?? null } : result
}

/**
 * Build the fetch request for one record's full payload.
 *
 * ⛔ THIS MUST NOT DECIDE THE ADDRESS ITSELF, and it used to. It read
 * `config.queries[name].detailUrl` (retired since) directly and otherwise composed
 * `/data/<name>/<slug>.json` by hand, which was wrong three ways: it 404'd on
 * any query without `deferred:` (that file was only written for one then), it
 * could not see a host's live record lane at all, and its hand-rolled `{slug}`
 * replace ignored a route whose param is named anything else.
 *
 * Every one of those is already solved once, in the resolution the runtime and
 * the prerenderer share. So this hands the collection to that resolution and
 * asks it the same question they ask: `resolveFetchConfigs` decides where the
 * collection lives (a host's lane, or the compiled artifact) and what its
 * per-record source is, then `buildDetailConfig` turns that plus a param into a
 * request. A fourth answer computed here is a fourth thing to drift.
 *
 * Returns null when the query has no separate detail source — an external query
 * with no `record:` — and the caller's record is all there is.
 *
 * Exported for tests only — not re-exported from the package index.
 *
 * @param {Object|null} record
 * @param {string} query
 * @param {Object} [options]
 * @param {string} [options.param] - `useWholeRecord`'s
 * @param {Object|null} [options.from] - the fetch the record came by, resolved, in place of
 *   `query` (`sectionKey`, `../utils/section-key.js`)
 * @returns {{path?: string, url?: string, ask?: string, as: string}|null}
 */
export function buildDetailRequest(record, query, { param = null, from = null } = {}) {
  const name = from ? from.query : query
  if (!record || typeof record !== 'object' || !name) return null

  const website = getUniweb()?.activeWebsite
  const config = website?.config

  // One synthetic source, resolved by the shared rule — same inputs the
  // EntityStore passes, so the hook cannot disagree with the page it sits on.
  const resolved = from ?? resolveFetchConfigs([{ query, as: query }], {
    queries: config?.queries ?? null,
    services: config?.services ?? null,
    locale: website?.getActiveLocale?.() ?? null,
    defaultLocale: website?.getDefaultLocale?.() ?? null,
  }).get(query)

  if (!resolved) return null

  // ⛔ THE PARAM IS THE SITE'S, NOT THIS HOOK'S. It hardcoded `slug` until
  // 2026-09-04, so on a site routing `[id]` a hover card addressed a record by a
  // field the page it links to never uses (open-work U5). The order: the
  // caller's explicit `param`, else the param of the page that shows one record of
  // this query — the page the record's `$route` links to, and the field
  // `entity-store` matches on — else `slug`, the file lane's per-record key and the
  // documented default.
  let paramName = param || website?.recordPageFor?.(name)?.paramName || 'slug'
  // The field the query binds its page's URL segment to, when it binds one — else `$name`.
  let paramValue = routeParamValue(record, paramName, routeFieldOf(config?.queries?.[name]))
  // ⭐ A record in no folder of the site's has no `$name`, and the records service finds it by its
  // identity. ⛔ Until 2026-12-27 it was never asked for, and the card came back as if it were the
  // whole record.
  if (isMissing(paramValue) && resolved.ask) {
    paramName = 'uuid'
    paramValue = record.$uuid
  }
  if (isMissing(paramValue)) return null

  // The record is in hand, so `{slug}` in a per-record file pattern resolves to
  // ITS slug whatever the route's param is; `{param}` means a host-written
  // record pattern resolves too.
  return buildDetailConfig(resolved, { paramName, paramValue: String(paramValue), record })
}

const isMissing = (value) => value === undefined || value === null || value === ''

export default useWholeRecord
