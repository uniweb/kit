/**
 * What a search is narrowed to: the records of one entity type (`schema`), one part of the site
 * (`route`), one kind of result (`type`), and the version being read (`keep`).
 *
 * ⭐ ONE RULE FOR BOTH PROVIDERS, so a search finds the same things wherever it is answered. The
 * browser ranks a whole index and applies this before its `limit`. A server cuts at `limit` before
 * anything reaches the browser, so it has to be told what was asked (`asked`), and its answer goes
 * through the same test, since a server may know none of the words and answer from everything.
 * ⛔ Until 2026-12-26 a server wasn't told, and its best ten were filtered here: where ten papers
 * answered better than any person, a search for people showed nobody.
 *
 * ⭐ THE SITE'S QUERIES SAY WHICH RECORDS ARE OF A TYPE. A result names the query it came from
 * (`group`), which is the site's word, and a foundation serves many sites, so it names the type. The
 * two are compared as a section's data keys are filled (`sameSchema`): a foundation's `@/person` is
 * `@acme/person` in a hosted site's queries.
 */

import { sameSchema } from '@uniweb/core'

/** `/people` for `/people/`, and `''` for the whole site. */
const rootOf = (route) => route.split('/').filter(Boolean).map((segment) => `/${segment}`).join('')

/** By whole segments: `/people` holds itself and `/people/ada`, never `/people-and-places`. */
const isWithin = (route, root) => `${route ?? ''}/`.startsWith(`${root}/`)

/**
 * The type as the site's queries spell it, and the names of those that read it. Where a foundation's
 * own `@/person` could be two of the site's types, the one written that way is meant, else the first.
 */
function queriesOf(website, schema) {
  const types = Object.entries(website?.config?.queries ?? {}).map(([name, query]) => [name, query?.schema])
  const spelled = types.some(([, type]) => type === schema)
    ? schema
    : types.find(([, type]) => sameSchema(schema, type))?.[1]
  // An external query has no type, so `undefined` is never one.
  return { spelled, names: new Set(types.filter(([, type]) => type && type === spelled).map(([name]) => name)) }
}

/**
 * @param {Object} website - a Website
 * @param {Object} options - a query's `schema`, `route` and `type`, and `keep`, a test of a route
 * @returns {{ findsNothing: boolean, asked: Object, holds: (entry: Object) => boolean }}
 *   `findsNothing` when no query of the site reads the type, so no record of it can be found;
 *   `asked`, what tells a server the same; `holds`, whether an index's entry or a result is in it
 */
export function narrowing(website, { schema, route, type, keep } = {}) {
  const queries = schema ? queriesOf(website, schema) : null
  const root = route ? rootOf(route) : ''

  return {
    findsNothing: queries?.names.size === 0,
    asked: {
      ...(queries && { schema: queries.spelled }),
      ...(type && { type }),
      // As the language of the search shows it, which is how a host's index names a page (`own-route.js`).
      ...(root && { route: website.translateRoute?.(root) ?? root }),
    },
    holds: (entry) =>
      (!queries || queries.names.has(entry.group)) &&
      (!type || entry.type === type) &&
      (!root || isWithin(entry.route, root)) &&
      (!keep || keep(entry.route)),
  }
}
