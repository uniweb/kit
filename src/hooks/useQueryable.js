/**
 * useQueryable — what a site lets its visitors filter a query on.
 *
 * ⛔ RENAMED FROM `useCollectionQueryable`. An earlier pass kept the old name to
 * avoid breaking foundations — but nothing is published yet, and the word was
 * hiding the conflation this whole change removes: `queryable:` is declared on a
 * QUERY, and a query is not a set of files.
 *
 * Authors declare the queryable surface on a named QUERY, in `queries.yml`
 * (or under `queries:` in `site.yml`):
 *
 *   members:
 *     schema: '@std/person'
 *     queryable:
 *       department:
 *         type: enum
 *         label: Department
 *         options: [biology, physics, chemistry, geology]
 *       tenured:
 *         type: boolean
 *         label: Tenured
 *       start_year:
 *         type: range
 *         label: Start year
 *         min: 1800
 *         max: 2025
 *
 * Foundations consume this hook to render filter UIs and compose
 * where-objects from user interactions. The kit doesn't ship UI
 * components for the controls (different foundations have different
 * vocabularies); foundations build their own controls against the
 * metadata returned here.
 *
 * A section's own key says which query (`{ block, key }`), so a section type works on a
 * site whatever its author called it. `useRecords` asks for what the visitor picks.
 *
 * @example
 * function MemberFilters({ block, onChange }) {
 *   const queryable = useQueryable({ block, key: 'members' })
 *   const [values, setValues] = useState({})
 *   if (!queryable) return null
 *   return (
 *     <div>
 *       {Object.entries(queryable).map(([field, def]) => (
 *         <FilterControl
 *           key={field}
 *           field={field}
 *           def={def}
 *           value={values[field]}
 *           onChange={(v) => {
 *             const next = { ...values, [field]: v }
 *             setValues(next)
 *             onChange(composeWhereObject(next))
 *           }}
 *         />
 *       ))}
 *     </div>
 *   )
 * }
 *
 * Returns null when the query has no `queryable:` declared.
 *
 * @param {{ block: Object, key: string }|{ query: string }|string|null} from - the section and the
 *   declared key the records come under, or the query's name. Pass null/undefined to skip
 *   (returns null).
 * @returns {Object|null} The queryable metadata object, or null.
 */

import { getUniweb } from '@uniweb/core'
import { sectionKey } from '../utils/section-key.js'

export function useQueryable(from) {
  const { block, key, query } = from && typeof from === 'object' ? from : { query: from }
  const queryName = block || key ? sectionKey(block, key).cfg?.query : query
  if (!queryName) return null
  const website = getUniweb()?.activeWebsite
  if (!website) return null
  const config = website.config?.queries?.[queryName]
  if (!config || typeof config !== 'object') return null
  const queryable = config.queryable
  if (!queryable || typeof queryable !== 'object') return null
  return queryable
}

export default useQueryable
