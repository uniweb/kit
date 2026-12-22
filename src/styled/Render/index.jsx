/**
 * Render — the content engine.
 *
 * Walks a parsed content SEQUENCE and emits React. One node table, used by
 * everything in kit that renders authored content: `<Prose>` adds typography on
 * top, `<Article>` adds semantics on top of that, and a foundation can call
 * this directly.
 *
 * ── Why there is one table now ──
 *
 * There were two. This component predated the semantic parser's `sequence` and
 * walked raw ProseMirror by hand; `<Prose>` was written later against the
 * parsed shape. Same job, two implementations, and the older one rotted because
 * nothing exercised it. Measured 2026-07-30, before this rewrite:
 *
 *   - it dropped every inline mark. Its `paragraph` case called `extractText`,
 *     a helper written to extract PLAIN text, which concatenates `node.text`
 *     and discards `marks`. `Hello **world**` rendered as `Hello world`, and
 *     every link in an article vanished.
 *   - it dropped block math entirely — no `math_display` case, so a `$$…$$`
 *     fell to `default:`, which recurses `content`, which math has none of.
 *   - `<Prose>` meanwhile dropped every table, and that one was not even its
 *     fault: the sequence did not carry tables at all until the same day.
 *
 * All three were invisible because each renderer's own tests passed. Going
 * through the parser fixes the marks by construction — inline content arrives
 * already rendered to HTML with marks applied — and one table means math and
 * tables cannot be present in one lane and missing from the other.
 *
 * ── What it does NOT do ──
 *
 * Decorate. The defaults resolve references and supply behaviour — an icon's
 * library, a link's base path, a code block's highlighting, a video's playback
 * attributes — and otherwise emit semantic HTML with no classes. What a
 * blockquote LOOKS like is a foundation's decision and a site's `theme.yml`,
 * the same rule that keeps fixed palettes out of kit. The previous version
 * carried 23 hardcoded utility strings,
 * including `italic text-subtle` on blockquote — kit deciding a foundation's
 * design, and unreachable without forking the walker.
 *
 * `components` is the seam instead: pass a component for any element type and
 * it replaces the default, receiving `{ element, block, children }`. That is
 * how a foundation renders a concept block as its own accordion, or a
 * blockquote as its own pull-quote, without kit knowing either exists.
 *
 * @module @uniweb/kit/styled/Render
 */

import React from 'react'
// The parser is the runtime's: a foundation leaves `@uniweb/core` for the runtime to supply, so
// taking it from there, not from `@uniweb/semantic-parser`, puts no copy in the foundation.
import { getUniweb, parseContent, isStyleName } from '@uniweb/core'
import { PLACEMENTS } from '@uniweb/schemas/content'
import { getChildBlockRenderer, headingAnchor } from '../../utils/index.js'
import { videoProps } from '../media-props.js'
import { SafeHtml } from '../../components/SafeHtml/index.js'
import { Image } from '../../components/Image/index.js'
import { Media } from '../../components/Media/index.js'
import { Icon } from '../../components/Icon/index.js'
import { Link } from '../../components/Link/index.js'
import { FileLogo } from '../../components/FileLogo/index.js'
import { Code } from '../Section/renderers/Code.jsx'
import { Divider } from '../Section/renderers/Divider.jsx'

const INLINE_INSET_RE = /<uniweb-inset data-ref-id="([^"]+)"><\/uniweb-inset>/g

/**
 * Inline atoms the parser leaves as markers in a paragraph's HTML, because each
 * needs a React component rather than markup: an inset resolves to a Block, an
 * icon to <Icon> (which fetches library+name from the icon CDN), a picture
 * beside text to <Image>.
 *
 * One regex for all three so a paragraph carrying a mix is split in a single
 * pass and every fragment keeps its authored position.
 */
const INLINE_MARKER_RE =
  /<uniweb-inset data-ref-id="([^"]+)"><\/uniweb-inset>|<uniweb-icon data-index="(\d+)"><\/uniweb-icon>|<uniweb-image data-index="(\d+)"><\/uniweb-image>/g

/** Does this HTML string carry any inline marker needing component substitution? */
function hasInlineMarkers(html) {
  return typeof html === 'string' && /<uniweb-(?:inset|icon|image)\b/.test(html)
}

/**
 * Element types this engine knows about and deliberately renders NOTHING for.
 *
 * Listed rather than left to fall through `default:`, so a drop is a decision
 * someone wrote down. `tests/renderer-coverage.test.js` checks this set plus
 * the rendered set against the vocabulary the parser can actually emit, which
 * is what makes a NEW element type fail a test instead of vanishing.
 */
export const NOT_RENDERED = {
  dataBlock:
    'structured data, not prose — a component reads it from content.data[tag], ' +
    'or draws it where the author put it with `components={{ dataBlock }}`',
  inset_ref:
    'the stored form of a leaf inset (`![](@Component)`, `[@key]`, `[#id]`). ' +
    '@uniweb/core lifts it when it builds a Block — a placeholder in place, a ' +
    'Block in `block.insets` — so a section\'s content reaches this renderer as ' +
    'an `inset_placeholder`, which is what the `inset` case resolves. Its attrs ' +
    'carry a component NAME and no refId, so there is nothing here to look up — ' +
    'and kit answering for the name is the shadowing the inset_block case ' +
    'refuses. Consequence worth knowing: a document rendered here WITHOUT a Block ' +
    'built over it (a record\'s body passed straight in, say) keeps its ' +
    'inset_ref nodes, and they render nothing.',
  // `form` was here until 2026-10-18: the parser's element for the editor's
  // form node, which it reads nowhere since. A form's data is a `dataBlock`.
}

/**
 * The author's `{#id}`, if they wrote one.
 *
 * Reads the same two places the xref registry reads
 * (`@uniweb/kit/xref/registry.js`), because an id that numbers a figure and an
 * id that anchors it must be the same string — otherwise `[#fig-cells]` would
 * resolve to "Figure 3" and link to nothing.
 *
 * Emitting it matters beyond cross-references: it is what makes
 * `/page#fig-cells` land on the figure, and what gives EPUB and Paged.js real
 * internal links. Until 2026-07-31 nothing emitted it, so an authored id
 * existed only inside the registry and never reached the document.
 */
/** A file's name from its address — the last path segment, without a query or fragment. */
function fileNameOf(url) {
  return String(url || '').split(/[?#]/)[0].split('/').pop() || ''
}

function authoredId(element) {
  return element?.attrs?.id ?? element?.id ?? undefined
}

/**
 * Where the author placed a block in the flow — `left`, `right`, `wide` or
 * `full` — written as `data-placement` on the block's box, where a foundation's
 * stylesheet (or kit's `prose-tokens.css`) lays it out. Nothing for any other
 * value: the block sits in the text column, as it would with none.
 */
function placementOf(element) {
  const value = element?.attrs?.placement
  return PLACEMENTS.includes(value) ? value : undefined
}

/**
 * What the parser is told about the site when this walker parses a document:
 * the host's asset-URL pattern, `config.assets.url`, which turns an uploaded
 * picture's `assetId`/`assetExt` into the address the host serves it at.
 *
 * A section's own content is parsed by @uniweb/core when it builds the Block,
 * with the same options (`Block.parseOptions`), and usually arrives here as a
 * sequence. What arrives raw is a document a component hands over itself — a
 * record's body, typically — and until 2026-10-18 it was parsed with none, so
 * its pictures fell back to their stored `src`: a path on the backend that
 * stored them, which a page served from any other origin asked of its own.
 * `tests/document-assets.test.jsx` holds the two lanes to one address.
 */
function parseOptionsFor(block) {
  const website = block?.website ?? getUniweb()?.activeWebsite
  const assets = website?.config?.assets
  return assets ? { assets } : {}
}

/**
 * Normalize whatever a caller passed into a sequence.
 *
 * Accepts a parsed content object (`content.sequence`), a Block (its content is
 * already parsed), a ProseMirror doc, or an array of ProseMirror nodes. A raw
 * document is run through the parser rather than walked directly — that is the
 * whole point of having one table, and it is what makes inline marks work.
 */
export function toSequence(content, block) {
  if (Array.isArray(content?.sequence)) return content.sequence

  if (content?.type === 'doc') return parseContent(content, parseOptionsFor(block)).sequence
  if (Array.isArray(content)) return parseContent({ type: 'doc', content }, parseOptionsFor(block)).sequence

  if (block) {
    if (Array.isArray(block.parsedContent?.sequence)) return block.parsedContent.sequence
    const raw = block.rawContent?.doc ?? block.rawContent
    if (raw?.type === 'doc') return parseContent(raw, parseOptionsFor(block)).sequence
  }

  return null
}

/**
 * Render an HTML paragraph fragment containing inline markers — an inset's
 * (`<uniweb-inset data-ref-id="…">`), an icon's or a picture's
 * (`<uniweb-icon data-index="…">`, `<uniweb-image data-index="…">`). HTML chunks
 * render via SafeHtml; an inset via the framework's child-block renderer, the
 * path block-level insets take, scoped to one inset; an icon or a picture via
 * its component, from the element's `children`.
 */
function renderParagraphWithInsets(html, block, element) {
  // An icon or a picture needs no Block, so a paragraph carrying only those still
  // resolves without one — only insets require `block` for the getInset() lookup.
  const icons = (element?.children || []).filter((c) => c?.type === 'icon')
  const pictures = (element?.children || []).filter((c) => c?.type === 'image')
  if (!block && !icons.length && !pictures.length) return <SafeHtml value={html} as="span" />

  const InsetRenderer = getChildBlockRenderer()
  const parts = []
  let lastIdx = 0
  INLINE_MARKER_RE.lastIndex = 0
  let match
  while ((match = INLINE_MARKER_RE.exec(html)) !== null) {
    if (match.index > lastIdx) {
      parts.push(<SafeHtml key={`t${lastIdx}`} value={html.slice(lastIdx, match.index)} as="span" />)
    }

    const refId = match[1]
    const iconIndex = match[2]
    const pictureIndex = match[3]

    if (refId !== undefined) {
      const insetBlock = block?.getInset?.(refId)
      if (insetBlock && InsetRenderer) {
        parts.push(<InsetRenderer key={`i${refId}`} blocks={[insetBlock]} />)
      }
    } else if (iconIndex !== undefined) {
      // Ordinal into the icons of this element's `children`, in document order
      // — the contract semantic-parser's getTextContent() emits the marker on.
      const icon = icons[Number(iconIndex)]
      if (icon) parts.push(<Icon key={`ic${iconIndex}`} {...icon.attrs} />)
    } else if (pictureIndex !== undefined) {
      // Ordinal into the pictures (`image` entries) of `children`, the same
      // contract. Inline in the text, so no <figure>: a caption has no place
      // inside a paragraph, and the alternative text stands in for it.
      // ⛔ Until 2026-10-18 the parser left no marker, and a picture beside text
      // was drawn nowhere.
      const picture = pictures[Number(pictureIndex)]
      if (picture) {
        const { url, src, alt, caption, width, height, loading } = picture.attrs || {}
        parts.push(
          <Image
            key={`im${pictureIndex}`}
            src={url || src}
            alt={alt || caption || ''}
            width={width}
            height={height}
            loading={loading}
          />
        )
      }
    }

    lastIdx = match.index + match[0].length
  }
  if (lastIdx < html.length) {
    parts.push(<SafeHtml key={`t${lastIdx}`} value={html.slice(lastIdx)} as="span" />)
  }
  return parts
}

/** Render a list of sequence elements. */
function renderAll(sequence, block, components) {
  return (sequence || []).map((element, i) => (
    <SequenceElement key={i} element={element} block={block} components={components} />
  ))
}

/**
 * A link's `role` — `button` for a `[Go](/x){button}`, or an authored hint such
 * as `nav` — as the `data-role` its anchor carries: a style name or nothing, as
 * the parser writes it on an inline link. It is what lets a stylesheet tell a
 * button from a link. ⛔ Dropped until 2026-10-19.
 */
function roleOf(role) {
  return isStyleName(role) ? role : undefined
}

/**
 * A paragraph — or the `link` the parser promoted it to — drawn without its
 * `<p>`, where the box around it is the block: a table cell, a tight list's item.
 */
function renderBare(element, block) {
  if (element.type === 'link') {
    const { href, label, role } = element.attrs || {}
    return (
      <Link to={href} data-role={roleOf(role)}>
        {label}
      </Link>
    )
  }
  if (!element.text) return null
  return hasInlineMarkers(element.text) ? (
    renderParagraphWithInsets(element.text, block, element)
  ) : (
    <SafeHtml value={element.text} as="span" />
  )
}

/**
 * A tight list's item — the markdown default, no blank line between items —
 * draws its text bare, as markdown does (`<li>One</li>`), and anything else it
 * holds, a nested list, as written.
 *
 * `loose` is the author's: content-reader sets it, only when true, and the
 * parser carries it in the list's `attrs`. ⛔ Until 2026-10-19 every item drew
 * its paragraph's `<p>`, and a typography layer reads a paragraph in an item as
 * a loose list — so every list was spaced like one, its items 1.25em apart
 * instead of 0.5em.
 *
 * An item holding more than one paragraph is drawn as written whatever the flag
 * says, since joined they would read as one; and an element the foundation
 * renders its own way (`components`) is left to its renderer.
 */
function renderTightItem(sequence, block, components) {
  const items = sequence || []
  const bare = items.filter((element) => element?.type === 'paragraph' || element?.type === 'link')
  if (bare.length !== 1 || components?.[bare[0].type]) return renderAll(items, block, components)
  return items.map((element, i) =>
    element === bare[0] ? (
      <React.Fragment key={i}>{renderBare(element, block)}</React.Fragment>
    ) : (
      <SequenceElement key={i} element={element} block={block} components={components} />
    )
  )
}

/**
 * A table cell's contents, with a lone block UNWRAPPED.
 *
 * The schema declares `tableCell` as `paragraph+`, so a markdown cell is always
 * exactly one block — and emitting its `<p>` faithfully is what a typography
 * layer then gives paragraph margins to. Measured on a real docs site: 17.5px
 * top and bottom inside every cell, turning a one-line reference row into 75px.
 *
 * TWO shapes reach a cell, which is easy to miss and was: an ordinary paragraph,
 * and a `link` — because the parser PROMOTES a paragraph holding nothing but a
 * link, which is what makes a link on its own line a call to action in prose.
 * A cell whose whole content is a link is the same promotion arriving somewhere
 * it means nothing, so it unwraps too. Fixing only the paragraph left every
 * link-only cell tall, which is how this was found: 17 of them on one page.
 *
 * A cell holding genuinely several blocks still gets them, because that is what
 * it is.
 */
function renderCell(cell, block, components) {
  const children = cell.children || []
  if (children.length !== 1) return renderAll(children, block, components)

  const [only] = children

  if (only?.type === 'paragraph' || only?.type === 'link') return renderBare(only, block)

  if (only?.type === 'button') {
    return <Link to={only.attrs?.href}>{only.text}</Link>
  }

  return renderAll(children, block, components)
}

/**
 * An image in the flow: its figure, its place on the page, and its caption line, which holds the
 * caption and the image's author — its credit — as a document's holds its author and description.
 * The figure says it is an image's (`data-kind="image"`), as a video's and a diagram's say theirs,
 * so `prose-tokens.css` lays out the figures kit draws and leaves a foundation's own alone.
 * `frame` goes around the picture alone, for an entry of a foundation's `components` that keeps the rest.
 *
 * @param {Object} props
 * @param {Object} props.element - the image element
 * @param {React.ElementType} [props.frame]
 */
export function ImageElement({ element, frame: Frame = React.Fragment }) {
  const { url, src, alt, caption, author, role, width, height, loading } = element.attrs || {}
  if (role === 'icon') return <Icon {...element.attrs} />
  return (
    <figure id={authoredId(element)} data-kind="image" data-placement={placementOf(element)}>
      {/* The size holds the picture's place on the page while its file loads. ⛔ Until
          2026-11-02 only `<Visual>` passed it on, so what's under a picture in a page's
          body jumped when the file arrived, whatever its author wrote. */}
      <Frame>
        <Image src={url || src} alt={alt || caption || ''} width={width} height={height} loading={loading} />
      </Frame>
      {(caption || author) && (
        <figcaption>
          {caption}
          {caption && author && ' — '}
          {author && <span data-role="author">{author}</span>}
        </figcaption>
      )}
    </figure>
  )
}

/**
 * One element of a sequence.
 *
 * A `components` entry for the element's type replaces the default entirely and
 * receives `{ element, block, children }` — `children` being the rendered
 * sub-elements for the container types, so an override can rewrap without
 * re-implementing the walk.
 */
export function SequenceElement({ element, block, components }) {
  if (!element) return null

  const Override = components?.[element.type]
  if (Override) {
    const children = element.children ? renderAll(element.children, block, components) : undefined
    return <Override element={element} block={block} children={children} />
  }

  switch (element.type) {
    case 'heading': {
      // A `#>` label line (role: "pretitle") is not a document heading: no
      // anchor id, no h-tag — it would pollute outlines and tables of
      // contents. It renders as a paragraph the design targets via
      // [data-role="pretitle"]; its hash count means nothing.
      if (element.attrs?.role === 'pretitle') {
        return (
          <p data-role="pretitle">
            {hasInlineMarkers(element.text) ? (
              renderParagraphWithInsets(element.text, block, element)
            ) : (
              <SafeHtml value={element.text} as="span" />
            )}
          </p>
        )
      }
      const level = Math.min(element.level || 1, 6)
      const Tag = `h${level}`
      // The id is the anchor `useHeadings()` and every in-page nav link
      // resolve against, so it is behaviour rather than decoration.
      // `headingId()` runs stripTags() first, so a marker in the text does not
      // change the anchor — an icon in a heading keeps the id the TOC links to.
      return (
        <Tag id={headingAnchor(element, block)}>
          {hasInlineMarkers(element.text) ? (
            renderParagraphWithInsets(element.text, block, element)
          ) : (
            <SafeHtml value={element.text} as="span" />
          )}
        </Tag>
      )
    }

    case 'paragraph': {
      if (!element.text) return null
      if (hasInlineMarkers(element.text)) {
        return <p>{renderParagraphWithInsets(element.text, block, element)}</p>
      }
      return (
        <p>
          <SafeHtml value={element.text} as="span" />
        </p>
      )
    }

    case 'image':
      return <ImageElement element={element} />

    // A file — a PDF — with an optional preview: one link to the file, holding
    // the preview (or a file badge, when there is none) and the document's name.
    // The author and description describe the RESOURCE, so they sit in the
    // caption, and the preview's alt is empty — the name labels the link. <Link>
    // treats a file address as a download and applies the base path. Until
    // 2026-09-29 the parser delivered a document as an image, and this drew
    // `<img src="report.pdf">`.
    case 'document': {
      // `file` is the file's own name — the parser reads it from the address, and a build
      // that copies the file under a hashed name stamps the one it had; the address is
      // the fallback for content parsed before documents carried one (2026-09-29).
      const { url, alt, caption, preview, author, description, name: file } = element.attrs || {}
      const name = caption || alt || file || fileNameOf(url)
      return (
        <figure id={authoredId(element)} data-kind="document">
          <Link to={url}>
            {preview ? <Image src={preview} alt="" /> : <FileLogo filename={file || url} />}
            <span>{name}</span>
          </Link>
          {(author || description) && (
            <figcaption>
              {author && <span data-role="author">{author}</span>}
              {author && description && ' — '}
              {description && <span>{description}</span>}
            </figcaption>
          )}
        </figure>
      )
    }

    // A figure, as an image is: it carries the video's id and placement and its
    // caption, and <Media> gets what it reads — the address, the poster and the
    // playback flags. ⛔ Until 2026-10-15 the element was spread into <Media>,
    // which put the rest on its box as attributes (`role="video"`, `caption=…`)
    // and the caption on no line at all.
    case 'video': {
      const { caption } = element.attrs || {}
      return (
        <figure id={authoredId(element)} data-kind="video" data-placement={placementOf(element)}>
          <Media {...videoProps(element.attrs)} />
          {caption && <figcaption>{caption}</figcaption>}
        </figure>
      )
    }

    case 'icon':
      return <Icon {...element.attrs} />

    case 'codeBlock': {
      // The lines its fence marks, and above it the title its author gave, else the file it is from,
      // in their words: a figure, the way a listing and its caption are one.
      const attrs = element.attrs || {}
      const code = <Code content={element.text || ''} language={attrs.language || ''} highlightLines={attrs.highlight || undefined} />
      const title = attrs.title || attrs.filename
      if (!title) return code
      return (
        <figure data-kind="code">
          <figcaption>{title}</figcaption>
          {code}
        </figure>
      )
    }

    case 'math': {
      // MathML is pre-compiled at parse time; the browser renders it natively,
      // so no runtime math library ships. semantic-parser rebuilds it from the
      // MathML allowlist before it gets here. Missing here until 2026-07-30,
      // which is why math vanished from every <Article>.
      if (!element.mathml) return null
      const display = element.display !== false
      const Tag = display ? 'div' : 'span'
      return (
        <Tag
          id={authoredId(element)}
          className={display ? 'math-display' : 'math-inline'}
          dangerouslySetInnerHTML={{ __html: element.mathml }}
        />
      )
    }

    case 'list': {
      const Tag = element.style === 'ordered' ? 'ol' : 'ul'
      // The number an ordered list starts at is the author's (`3. Three`).
      // ⛔ Dropped until 2026-10-19, so every ordered list counted from 1.
      const start = element.attrs?.start
      const tight = !element.attrs?.loose
      return (
        <Tag start={Tag === 'ol' && Number.isInteger(start) && start !== 1 ? start : undefined}>
          {element.children?.map((itemSequence, i) => (
            <li key={i}>
              {tight
                ? renderTightItem(itemSequence, block, components)
                : renderAll(itemSequence, block, components)}
            </li>
          ))}
        </Tag>
      )
    }

    case 'table': {
      // Semantic markup, no decoration: `<thead>` when the first row is
      // headers, `<th>`/`<td>` from each cell's own flag, and alignment and
      // spans carried through. Cells render their nested sequence, so a cell
      // keeps its marks and may hold any block.
      const rows = element.rows || []
      if (!rows.length) return null
      const [first, ...rest] = rows
      const hasHeader = first.cells?.some((cell) => cell.header)

      const renderRow = (row, key) => (
        <tr key={key}>
          {row.cells?.map((cell, i) => {
            const CellTag = cell.header ? 'th' : 'td'
            return (
              <CellTag
                key={i}
                style={cell.align ? { textAlign: cell.align } : undefined}
                colSpan={cell.colspan > 1 ? cell.colspan : undefined}
                rowSpan={cell.rowspan > 1 ? cell.rowspan : undefined}
              >
                {renderCell(cell, block, components)}
              </CellTag>
            )
          })}
        </tr>
      )

      // The one class the engine emits, and it is behaviour rather than
      // decoration: a table wider than its column has to scroll inside its own
      // box or it pushes the whole page sideways. Nothing about how the table
      // LOOKS is decided here — borders, padding and header weight come from
      // the typography layer, which answers to the site's theme.yml.
      //
      // Kept deliberately when the rest of kit's table styling went: a real
      // docs site (uniweb-site) has no table CSS of its own and relied on kit
      // for exactly this, so dropping it would have broken every wide
      // reference table on a phone.
      // The scrolling box is the block in the flow, so it carries the placement;
      // the caption is the table's own, from its caption line.
      const caption = element.attrs?.caption
      return (
        <div className="overflow-x-auto" data-placement={placementOf(element)}>
          <table id={authoredId(element)}>
            {caption && <caption>{caption}</caption>}
            {hasHeader && <thead>{renderRow(first, 'h')}</thead>}
            <tbody>{(hasHeader ? rest : rows).map((row, i) => renderRow(row, i))}</tbody>
          </table>
        </div>
      )
    }

    case 'blockquote':
      return <blockquote>{renderAll(element.children, block, components)}</blockquote>

    case 'inset_block': {
      // A container reaching this case was NOT lifted — @uniweb/core rewrites
      // every `inset_block` to an `inset_placeholder` when it builds the render
      // graph, so the normal path is the `inset` case below, which resolves the
      // component against the FOUNDATION. This is what is left for a document
      // rendered without a Block behind it.
      //
      // kit does not map the name to one of its own components. A foundation
      // shipping its own Alert would be shadowed by ours, which inverts who
      // owns a site's vocabulary. A visible container that keeps its body,
      // never a drop.
      return (
        <div data-inset-block={element.component || 'unknown'}>
          {renderAll(element.children, block, components)}
        </div>
      )
    }

    case 'concept_block': {
      // A tagged prose fence (```md:faq). Same rule one layer over: the tag
      // names CONTENT, and the set of concepts belongs to whoever edits or
      // renders it. The tag rides on a data attribute where a foundation's CSS
      // can reach it — or it passes `components={{ concept_block: … }}` and
      // renders the concept itself.
      return (
        <div data-concept={element.tag || 'unknown'}>
          {renderAll(element.children, block, components)}
        </div>
      )
    }

    case 'inset': {
      if (!block || !element.refId) return null
      const insetBlock = block.getInset?.(element.refId)
      if (!insetBlock) return null
      const InsetRenderer = getChildBlockRenderer()
      if (!InsetRenderer) return null
      return <InsetRenderer blocks={[insetBlock]} />
    }

    // A link promoted out of a paragraph — it stood alone on its line, which is
    // how an author writes a call to action.
    case 'link': {
      const { href, label, role } = element.attrs || {}
      return (
        <p>
          <Link to={href} data-role={roleOf(role)}>
            {label}
          </Link>
        </p>
      )
    }

    // ⛔ A `button` element was drawn here until 2026-10-18 — the shape the
    // parser's reader of the editor's `button` node made, read nowhere since
    // that day. A button is a `link` with `role: 'button'`.

    // `type` is content — `---{type=dots}` is a different divider, not a
    // differently-styled one — so a typed divider resolves to <Divider>. A plain
    // one is a bare <hr>, whose space is the stylesheet's like every other
    // element's here. ⛔ Until 2026-10-19 it was <Divider>'s `<hr class="my-6">`,
    // and that utility halved the prose layer's 3em.
    case 'divider': {
      const type = element.attrs?.type
      return type && type !== 'hr' ? <Divider type={type} /> : <hr />
    }

    default:
      return null
  }
}

/**
 * Render — walk a content sequence and emit React.
 *
 * Returns a FRAGMENT. No wrapper, no classes: spacing and typography are the
 * caller's, which is what makes this usable as an engine. `<Prose>` supplies a
 * typography container; a foundation with its own type system supplies nothing
 * and lays the elements out itself.
 *
 * @param {Object} props
 * @param {Object|Array} [props.content] - The `content` a section receives, whole (its
 *   `sequence` is what is drawn), a ProseMirror doc, or an array of ProseMirror nodes
 * @param {Object} [props.block] - Block instance; supplies content when none is
 *   passed, and resolves insets
 * @param {Object} [props.components] - Per-element-type renderer overrides
 */
export function Render({ content, block, components }) {
  const sequence = toSequence(content, block)
  if (!sequence?.length) return null
  return <>{renderAll(sequence, block, components)}</>
}

export default Render
