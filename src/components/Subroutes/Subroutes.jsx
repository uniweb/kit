/**
 * Subroutes and SubrouteLink — a page's own addresses, for the code on a page that owns the path
 * below its address (`subroutes: true`; `useSubroute`, which says what that is).
 */

import React, { cloneElement, createElement, isValidElement } from 'react'
import { findPageForRoute, getUniweb } from '@uniweb/core'
import { Link } from '../Link/Link.jsx'
import { useWebsite } from '../../hooks/useWebsite.js'
import { useSubroute, subrouteParts, subrouteRoute } from '../../hooks/useSubroute.js'

/** A state with the values its pattern captured, as props: a component, or an element given them too. */
function stateOf(value, captured) {
  if (value === null || value === undefined || value === false) return null
  if (isValidElement(value)) return Object.keys(captured).length > 0 ? cloneElement(value, captured) : value
  if (typeof value === 'function' || (typeof value === 'object' && value.$$typeof)) return createElement(value, captured)
  return value
}

/**
 * What the page draws for its subroute, chosen from `routes`: each key a pattern in the site's
 * route syntax, written from the page's own address, and each value a component or an element. A
 * static pattern wins over one with a parameter, then the order written decides: `:name` takes one
 * segment and a final `:name*` the rest, and what they capture reaches the state as props.
 *
 * `notFound` is what the page shows for a subroute none of them names. A host that renders the
 * visit's first view then answers that address as not found, as it does a record page whose record
 * doesn't exist. The page's own address, `/`, is the site's, so it is never not found.
 *
 * @example
 * <Subroutes
 *   routes={{
 *     '/': <Overview />,
 *     '/members': Members,
 *     '/members/:id': <Member labels={labels} />,   // rendered <Member labels={labels} id="42" />
 *   }}
 *   notFound={<NoSuchScreen />}
 * />
 *
 * @param {{ routes: Object<string, *>, notFound?: * }} props
 */
export function Subroutes({ routes, notFound = null }) {
  const { path } = useSubroute()
  const states = Object.entries(routes || {}).map(([pattern, value]) => ({ route: subrouteParts(pattern).path, value }))
  const { page: state, params } = findPageForRoute(states, path)
  if (state) return stateOf(state.value, params)
  // Heard only by a host's render of the visit's first view; the browser sends no status.
  if (path !== '/') getUniweb()?.routingComponents?.notFound?.()
  return notFound ?? null
}

/**
 * A link to a subroute of the page on screen, written from the page's own address
 * (`/members/42`). It is the site's own link (`Link`): in the reader's language, a click staying
 * in the browser and a modified click opening a tab, and it says `aria-current="page"` on the
 * subroute it names.
 *
 * @example
 * <SubrouteLink to="/members">{labels.members}</SubrouteLink>
 *
 * @param {{ to?: string } & Object} props - and any prop `Link` takes
 */
export function SubrouteLink({ to = '/', ...props }) {
  const { website } = useWebsite()
  const { path } = useSubroute()
  const current = subrouteParts(to).path === path ? 'page' : undefined
  return <Link aria-current={current} {...props} to={subrouteRoute(website, to)} />
}

export default Subroutes
