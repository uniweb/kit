/**
 * A search result's route, as its page has it.
 *
 * An index names each page by a route, and a host's index names it by the one the reader's language
 * shows (`/domaines`) where a static build's names it by the page's own (`/practice`, a page's
 * `route` in every language). A result is compared with the site's pages, with the versions they
 * hold and with a `route` filter, so it says the page's own on both. Its `href` is left as it came:
 * a `<Link>` writes either in the reader's language.
 *
 * ⛔ Until 2026-12-23 a result kept the index's route, so on a hosted site a search limited to
 * `/docs` found nothing in a language that shows `/docs` elsewhere.
 *
 * @param {Object} website - a Website
 * @returns {(route: string) => string}
 */
export function ownRoutes(website) {
  const own = new Set((website?.pages ?? []).map((page) => page.route))
  return (route) => (!route || own.has(route) ? route : (website?.reverseTranslateRoute?.(route) ?? route))
}
