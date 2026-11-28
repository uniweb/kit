/**
 * What a section shows, as schema.org JSON-LD: a question and its answer, an event, a product.
 *
 * Framework writes what the site and the page are into the prerendered head (`WebSite`,
 * `WebPage`, `BreadcrumbList` and the site's publisher). What a section's content means only its
 * section type knows, so it states it here, in its render: the block goes out with the section,
 * prerendered on every lane, and its node points at the page's and the publisher's by the `@id`s
 * framework uses (`useStructuredDataIds`). Nothing is authored: the data comes from the section's
 * content and records, so it never drifts from what the page shows [2026-11-28].
 *
 * ⭐ WHAT THIS DOES FOR YOU, which each foundation used to write itself:
 * - `@context` is added;
 * - every `<` is written as `<`, so a field holding `</script>` cannot end the script. A
 *   content string decoded to text (`stripTags`) gives the literal `<` back, so this is not
 *   optional;
 * - empty values are dropped, at every depth, so a node states only what the section holds.
 *
 * @param {Object} props
 * @param {Object|Object[]} props.data - a node, or a list of nodes (written as one `@graph`)
 *
 * @example
 * import { StructuredData, useStructuredDataIds, stripTags } from '@uniweb/kit'
 *
 * function Faq({ content, block }) {
 *   const ids = useStructuredDataIds(block)
 *   const faq = {
 *     '@type': 'FAQPage',
 *     '@id': ids.page,
 *     mainEntity: content.items.map((item) => ({
 *       '@type': 'Question',
 *       name: stripTags(item.title),
 *       acceptedAnswer: { '@type': 'Answer', text: stripTags(item.paragraphs.join(' ')) },
 *     })),
 *   }
 *   return <>…<StructuredData data={faq} /></>
 * }
 */
import { structuredDataIds, absoluteUrl } from '@uniweb/core'
import { standardStructuredData } from '@uniweb/schemas/structured-data'

/** A value without its empty parts, at every depth: null, undefined, '', [] and {}. */
function compact(value) {
  if (Array.isArray(value)) {
    const items = value.map(compact).filter((item) => item !== undefined)
    return items.length ? items : undefined
  }
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, entry] of Object.entries(value)) {
      const kept = compact(entry)
      if (kept !== undefined) out[key] = kept
    }
    return Object.keys(out).length ? out : undefined
  }
  return value === null || value === undefined || value === '' ? undefined : value
}

/**
 * The `@id`s of the site's, the publisher's and the page's nodes, which framework writes into the
 * page's head, for a section's node to point at: `{ site, publisher, page }`, each null where the
 * site's address is unknown (then framework writes none).
 *
 * @param {Object} block - the section's Block
 * @returns {{ site: string|null, publisher: string|null, page: string|null }}
 */
export function useStructuredDataIds(block) {
  return structuredDataIds(block?.website, block?.page)
}

/**
 * A standard record (`@std/location`, `@std/article`, `@std/event`, `@std/person`, `@std/product`,
 * `@std/service`, `@std/testimonial`, `@std/publication`) as the schema.org node a section states for
 * it, for `<StructuredData data={…} />`: the type's own mapping against its fields
 * (`@uniweb/schemas/structured-data`), with the page's `@id`s and the site's address. A location
 * gives its address in parts, its geo point and its opening hours; an article its author and dates,
 * published by the site's publisher; a testimonial a review of the publisher.
 *
 * The record is as the section receives it, its brief at the top or whole. With `main`, it is the
 * subject of its page (a record's own page, under `[slug]`): its node takes the page's address and
 * points at the page (`mainEntityOfPage`). Null for a type with no mapping, or a record that states
 * nothing.
 *
 * @param {Object} block - the section's Block
 * @param {string} type - the record's data schema, such as `@std/event`
 * @param {Object} record - one record, as served
 * @param {Object} [options]
 * @param {boolean} [options.main] - the record is its page's subject
 * @param {string} [options.url] - the record's own page, where it isn't this one
 * @param {string} [options.type] - a more specific schema.org type, such as `Dentist` or `BlogPosting`
 * @param {string} [options.currency] - an ISO code, for a price
 * @returns {Object|null}
 *
 * @example
 * const node = recordStructuredData(block, '@std/event', content.data.event, { main: true })
 * return <>…<StructuredData data={node} /></>
 *
 * // A list states each record:
 * <StructuredData data={content.data.locations.map((place) => recordStructuredData(block, '@std/location', place, { type: 'Dentist' }))} />
 */
export function recordStructuredData(block, type, record, options = {}) {
  const website = block?.website
  const page = block?.page
  const ids = structuredDataIds(website, page)
  const pageAddress = options.main && page ? website?.getPageUrl?.(page) ?? null : null
  return standardStructuredData(type, record, {
    ...options,
    ids,
    absolute: (path) => absoluteUrl(website?.url, path),
    url: options.url ? absoluteUrl(website?.url, options.url) : pageAddress,
  })
}

export function StructuredData({ data }) {
  const node = compact(Array.isArray(data) ? { '@graph': data } : data)
  if (!node || typeof node !== 'object' || Array.isArray(node)) return null
  const json = JSON.stringify({ '@context': 'https://schema.org', ...node }).replace(/</g, '\\u003c')
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />
}

export default StructuredData
