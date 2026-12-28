/**
 * WHERE A LIST COMES FROM: the fetch that fills one of a section's keys, or one of the site's queries
 * asked for by its name. `useRecords`, `useWholeRecord` and `useQueryable` ask here.
 *
 * ⭐ A SECTION TYPE KNOWS ITS OWN KEYS, never what a site's author called the query behind one: the same
 * `People` shows `people` on one site and `staff` on another. So a hook that works on a section's records
 * takes `{ block, key }`, and the site says which fetch that is.
 *
 * ⭐ The answer is the entity store's (`EntityStore#fills`, `@uniweb/core`), by the rule that filled the key
 * for the render, so what a hook asks and what the section was given can't come from two places. This
 * module only says which section the store is asked about.
 */

import { getUniweb } from '@uniweb/core'

/**
 * @typedef {Object} ListSource
 * @property {Object} website
 * @property {Object} section - what the store is asked about: a Block, or an object shaped like one
 * @property {Object|null} meta - the runtime meta of what declares the key
 * @property {Object|null} cfg - the fetch that fills the key, resolved; null when none does
 */

/**
 * The fetch behind a key a section declares.
 *
 * @param {Object} block
 * @param {string} key - one of the keys under `data:` in its type's `meta.js`
 * @returns {ListSource}
 * @throws when either is missing, and when the section has no such key: on every site, its component would
 *   draw nothing and say nothing
 */
export function sectionKey(block, key) {
  if (!block || !key) throw new Error('A section’s records are named by both: { block, key }, the key being one its meta.js declares')
  const website = block.website
  const meta = getUniweb().getComponentMeta(block.type)
  const section = asWritten(block, key)
  const cfg = website.entityStore.fills(section, meta).get(key)?.cfg ?? null
  if (!cfg && block.parsedContent?.data?.[key] === undefined) {
    throw new Error(`${block.type} has no \`${key}\` in its content.data: declare it under \`data:\` in its meta.js`)
  }
  return { website, section, meta, cfg }
}

/**
 * One of the site's queries, by its name, as a section of the page the visitor is on would ask it: a query
 * with a condition on the page's address (`:slug`) is bound to this page, where without one its condition
 * would be left out and it would answer every record.
 *
 * `current: include`, because a page about one of the query's records gives a section that record alone,
 * and a query asked for by name is its list.
 *
 * @param {string} query
 * @returns {ListSource}
 */
export function queryByName(query) {
  const website = getUniweb().activeWebsite
  const section = { fetch: { query, current: 'include' }, page: website.activePage, website }
  const meta = { data: { [query]: null } }
  return { website, section, meta, cfg: website.entityStore.fills(section, meta).get(query)?.cfg ?? null }
}

/**
 * A section as its author wrote it. A static build leaves the answer to a section's own fetch in the section,
 * where the store takes it for the key's value and asks nothing more. A visitor's choice is of the whole
 * query, so that answer is left out here, and the fetch it came from is the one that fills the key.
 *
 * Entries the author wrote under the key, in a data block, stay: they are its value whatever a fetch says.
 */
function asWritten(block, key) {
  const { fetch, page, website, dynamicContext, heldData, parsedContent } = block
  if (heldData?.[key] === undefined) return block
  if (parsedContent?.sequence?.some((element) => element?.type === 'dataBlock' && element.tag === key)) return block
  if (![fetch].flat().some((entry) => (entry?.as ?? entry?.query ?? entry) === key)) return block
  return { fetch, page, website, dynamicContext, heldData: { ...heldData, [key]: undefined } }
}
