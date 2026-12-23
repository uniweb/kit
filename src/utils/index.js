/**
 * Kit Utilities
 *
 * Common utility functions for kit components.
 */

import { clsx } from 'clsx'
import { twMerge, twJoin } from 'tailwind-merge'

// Re-export tailwind-merge utilities
export { twMerge, twJoin }

// ─────────────────────────────────────────────────────────────────
// Locale Utilities
// ─────────────────────────────────────────────────────────────────

/**
 * Locale display names and label resolution now live in `@uniweb/core`, because
 * core is what BUILDS the locale objects a foundation reads (`getLocales()`,
 * `website.langs`) and could not resolve a label from over here. Re-exported so
 * `import { LOCALE_DISPLAY_NAMES } from '@uniweb/kit'` keeps working.
 *
 * Imported by leaf subpath, not bare `@uniweb/core`, to keep the graph kit drags
 * into every foundation bundle small — the same reason `@uniweb/projections`
 * reaches for `@uniweb/core/locale-config`.
 */
export { LOCALE_DISPLAY_NAMES } from '@uniweb/core'

/**
 * Get display label for a locale.
 * Priority: locale.label (from site config) -> LOCALE_DISPLAY_NAMES -> code.toUpperCase()
 *
 * Thin alias for core's `localeLabel` — kept so the kit-facing name and the
 * existing foundation call sites do not move.
 *
 * @param {Object|string} locale - Locale object {code, label?} or locale code string
 * @returns {string} Display label for the locale
 *
 * @example
 * getLocaleLabel({ code: 'es', label: 'Spanish' }) // 'Spanish'
 * getLocaleLabel({ code: 'es' })                   // 'Español'
 * getLocaleLabel('es')                             // 'Español'
 * getLocaleLabel({ code: 'xx' })                   // 'XX'
 */
export { localeLabel as getLocaleLabel } from '@uniweb/core'

export { formatDate, dayOf } from './dates.js'

// ─────────────────────────────────────────────────────────────────
// Icon Utilities
// ─────────────────────────────────────────────────────────────────

/**
 * Short icon family codes (2-3 chars) used for dash-format parsing.
 * Matches the content-reader's ICON_FAMILIES_SHORT list.
 */
const ICON_SHORT_CODES = [
  'lu', 'hi', 'hi2', 'pi', 'tb', 'fi', 'bs', 'md', 'ai',
  'ri', 'si', 'io5', 'bi', 'vsc', 'wi', 'gi', 'fa', 'fa6'
]

const ICON_SHORT_CODE_SET = new Set(ICON_SHORT_CODES)

/**
 * Parse an icon reference string into { library, name }.
 *
 * Accepts all standard icon formats:
 * - Dash format:  "lu-house", "hi2-arrow-right"
 * - Colon format: "lu:house", "lucide:house"
 *
 * Returns null if the string doesn't match any known format.
 *
 * @param {string} ref - Icon reference string
 * @returns {{ library: string, name: string } | null}
 *
 * @example
 * parseIconRef('lu-house')       // { library: 'lu', name: 'house' }
 * parseIconRef('lu:house')       // { library: 'lu', name: 'house' }
 * parseIconRef('lucide:house')   // { library: 'lucide', name: 'house' }
 * parseIconRef('not-an-icon')    // null
 */
export function parseIconRef(ref) {
  if (!ref || typeof ref !== 'string') return null

  // Colon format: "lu:house", "lucide:house"
  const colonIdx = ref.indexOf(':')
  if (colonIdx > 0) {
    return { library: ref.slice(0, colonIdx), name: ref.slice(colonIdx + 1) }
  }

  // Dash format: "lu-house" — only short codes (2-3 chars) to avoid
  // ambiguity with regular hyphenated strings
  const dashIdx = ref.indexOf('-')
  if (dashIdx > 0) {
    const prefix = ref.slice(0, dashIdx)
    if (ICON_SHORT_CODE_SET.has(prefix)) {
      return { library: prefix, name: ref.slice(dashIdx + 1) }
    }
  }

  return null
}

// ─────────────────────────────────────────────────────────────────
// Runtime Utilities
// ─────────────────────────────────────────────────────────────────

/**
 * Get the child block renderer component from the runtime.
 * Internal — used by Visual and Render. Components should use ChildBlocks instead.
 */
export function getChildBlockRenderer() {
  return globalThis.uniweb.childBlockRenderer
}

/**
 * Renders child blocks or insets. Wrapper that defers runtime lookup to render time.
 *
 * By default renders each child as a bare component (no wrapper, no section chrome).
 * Pass `wrapAs` to opt into full section treatment.
 *
 * @param {Object} props
 * @param {Object} props.from - Parent block (renders block.childBlocks)
 * @param {Array} props.blocks - Explicit array of blocks to render
 * @param {string} [props.wrapAs] - Wrapper element tag for section treatment ('div', 'article', etc.)
 *
 * @example
 * import { ChildBlocks } from '@uniweb/kit'
 *
 * <ChildBlocks from={block} />
 * <ChildBlocks from={block} wrapAs="div" />
 */
export function ChildBlocks(props) {
  const Renderer = globalThis.uniweb.childBlockRenderer
  return Renderer(props)
}

// ─────────────────────────────────────────────────────────────────
// Class / String Utilities
// ─────────────────────────────────────────────────────────────────

/**
 * Merge class names with Tailwind CSS conflict resolution
 * @param {...string} classes - Class names to merge
 * @returns {string}
 */
export function cn(...inputs) {
  return twMerge(clsx(inputs))
}

const REFERENCES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }

/**
 * Strip HTML tags from a string — the plain text of a parser string.
 *
 * semantic-parser escapes the text it puts into its strings (`a<b` arrives as
 * `a&lt;b`), so the plain text decodes the references as well as dropping the
 * tags, in the browser and on the server alike.
 *
 * @param {string} html - HTML string
 * @returns {string} Plain text
 */
export function stripTags(html) {
  if (!html || typeof html !== 'string') return ''

  // Use DOMParser for safe HTML entity decoding
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    return doc.body.textContent || ''
  }

  // Fallback (no DOM — the server): drop the tags, then decode the references
  // a serializer writes. ⛔ Until 2026-10-14 it only dropped the tags.
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&(#[xX][0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (match, ref) => {
      if (ref[0] !== '#') return REFERENCES[ref] ?? match
      const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    })
}

// URL predicates live in url.js so href.js can use them without importing
// this barrel, which re-exports href.js in turn.
export { isExternalUrl, isFileUrl } from './url.js'

// ─────────────────────────────────────────────────────────────────
// Content Utilities
// ─────────────────────────────────────────────────────────────────

export { splitContent } from './splitContent.js'

// Prose href resolution — exported so a foundation rendering its own prose
// HTML resolves authored hrefs the same way kit's <Text> and <SafeHtml> do,
// rather than reinventing (and diverging from) it.
export { applyBasePath, resolveRoute, resolveHref, resolveProseHrefs } from './href.js'

/**
 * Detect media type from URL
 * @param {string} url
 * @returns {'youtube'|'vimeo'|'video'|'image'|'audio'|'unknown'}
 */
export function detectMediaType(url) {
  if (!url) return 'unknown'

  const lowerUrl = url.toLowerCase()

  if (lowerUrl.includes('youtube.com') || lowerUrl.includes('youtube-nocookie.com') || lowerUrl.includes('youtu.be')) {
    return 'youtube'
  }
  if (lowerUrl.includes('vimeo.com')) {
    return 'vimeo'
  }
  if (/\.(mp4|webm|ogg|mov|avi)/.test(lowerUrl)) {
    return 'video'
  }
  if (/\.(mp3|wav|ogg|flac|aac)/.test(lowerUrl)) {
    return 'audio'
  }
  if (/\.(jpg|jpeg|png|gif|svg|webp|avif)/.test(lowerUrl)) {
    return 'image'
  }

  return 'unknown'
}

// ─────────────────────────────────────────────────────────────────
// Form Submission
// ─────────────────────────────────────────────────────────────────

export { submitForm, deriveSummary } from './submitForm.js'
export { resolveSubmitTarget } from './submitTarget.js'
export {
  sendWithProof,
  prepareProof,
  fetchProof,
  solveChallenge,
  proofError,
  resolveServiceAddress,
  PROOF_HEADER
} from './proof.js'
export {
  resolveService,
  resolveServiceUrl
} from './services.js'

/**
 * The text of a ProseMirror node, flattened.
 *
 * @param {Object|string} node - A ProseMirror node
 * @returns {string}
 */
export function nodeText(node) {
  if (!node) return ''
  if (typeof node === 'string') return node
  if (node.text) return node.text
  if (node.content) return node.content.map(nodeText).join('')
  return ''
}

/**
 * The anchor id for a heading.
 *
 * One generator, used by every renderer that stamps a heading and by anything
 * that links to one. That agreement is the whole point: a table of contents
 * scrolls to an id some other module produced, so a second implementation is a
 * drift waiting to happen — and there were two, differing in whether they
 * stripped markup first, which decided whether a heading containing a link got
 * a usable anchor.
 *
 * A letter is a letter in any language, so `Été 2026` is `été-2026`, and a heading in Japanese
 * has an anchor at all. ⛔ It used to keep only a-z and 0-9, which made `Été` the anchor `t` and left
 * a heading with no such letter none. Marks stay too, or Hindi and Thai lose their vowels, and NFC
 * makes one text one anchor however it was typed. A heading in plain English is unchanged.
 *
 * @param {string} text - Heading text, plain or containing markup
 * @returns {string}
 */
export function headingId(text) {
  return stripTags(String(text ?? ''))
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
}

/**
 * Anchors for headings in order, each its own: the id an author wrote as written, and one made from a
 * heading's text numbered when an earlier heading has it — `example`, then `example-1`, `example-2` —
 * and never an anchor another heading already holds. GitHub numbers a file's headings this way, so a
 * link written for the file there lands on the same heading here.
 *
 * ⛔ Until 2026-12-05 every heading's anchor was made from its text alone, so a page with a heading
 * repeated under each part (a changelog's Added, a reference's Example) gave them one anchor: a link
 * to the second, and a contents entry for it, landed on the first.
 *
 * @param {Array<{ authored?: string|null, text: string }>} headings - in the order they stand
 * @returns {string[]}
 */
export function numberAnchors(headings) {
  const taken = new Set(headings.map((heading) => heading.authored).filter(Boolean))
  const counts = new Map()
  return headings.map(({ authored, text }) => {
    if (authored) return authored
    const base = headingId(text)
    if (!base) return base
    let n = counts.get(base) ?? 0
    let anchor = n ? `${base}-${n}` : base
    while (taken.has(anchor)) {
      n += 1
      anchor = `${base}-${n}`
    }
    counts.set(base, n)
    taken.add(anchor)
    return anchor
  })
}

/** Each page's headings and their anchors, numbered once for the page (`pageAnchors`). */
const anchorsByPage = new WeakMap()

/**
 * The anchors of a page's headings: every heading of its body sections, in order, but a label line
 * (`#>`), which is drawn as a paragraph and has none. Kept with the page until one of its sections'
 * content is not the content they were numbered from, as in an editor's preview.
 */
function pageAnchors(page) {
  const blocks = page?.getBodyBlocks?.() || []
  const sequences = blocks.map((block) => block?.parsedContent?.sequence)
  const held = anchorsByPage.get(page)
  if (held && held.sequences.length === sequences.length && held.sequences.every((s, i) => s === sequences[i])) return held.anchors

  const elements = []
  for (const sequence of sequences) {
    for (const element of sequence || []) {
      if (element?.type === 'heading' && element.attrs?.role !== 'pretitle') elements.push(element)
    }
  }
  const numbered = numberAnchors(elements.map((element) => ({ authored: element.attrs?.id || element.id || null, text: element.text || '' })))
  const anchors = new Map(elements.map((element, i) => [element, numbered[i]]))
  anchorsByPage.set(page, { sequences, anchors })
  return anchors
}

/**
 * The anchor of a heading in a parsed sequence: the id its author wrote, else one made from its text
 * and numbered on its page (`numberAnchors`). What `<Render>` stamps and what a contents list points at,
 * so the two can't disagree; a foundation drawing a heading of its own gives it this one too.
 *
 * A heading of a section outside the page's body (a header's, an inset's) has the anchor its text gives.
 *
 * @param {Object} element - A `heading` element of `content.sequence`
 * @param {Object} [block] - The section it belongs to, whose page numbers it
 * @returns {string}
 */
export function headingAnchor(element, block) {
  return anchorOnPage(element, block?.page)
}

/** `headingAnchor`, for a caller that holds the page rather than the section, as a contents list does. */
export function anchorOnPage(element, page) {
  const authored = element?.attrs?.id || element?.id
  if (authored) return authored
  if (page) {
    const anchor = pageAnchors(page).get(element)
    if (anchor !== undefined) return anchor
  }
  return headingId(element?.text || '')
}

// Service predicates — the one thing to call before rendering UI for a service.
export {
  isBackendEnabled,
  isSearchEnabled,
  isSubmitEnabled,
  isTrackingEnabled,
  isAssistantEnabled,
} from './servicePredicates.js'

// What a visitor did in a section, as a conversion or an engagement, as its author chose.
export { trackAction } from './trackAction.js'
