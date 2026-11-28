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
import { structuredDataIds } from '@uniweb/core'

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

export function StructuredData({ data }) {
  const node = compact(Array.isArray(data) ? { '@graph': data } : data)
  if (!node || typeof node !== 'object' || Array.isArray(node)) return null
  const json = JSON.stringify({ '@context': 'https://schema.org', ...node }).replace(/</g, '\\u003c')
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />
}

export default StructuredData
