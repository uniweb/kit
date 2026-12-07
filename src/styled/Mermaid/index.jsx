/**
 * Mermaid — a diagram drawn from its source text.
 *
 * Optional, and a foundation's choice: nothing in kit draws one on its own, so a
 * site whose content shows Mermaid as code keeps showing it. A foundation turns it
 * on where it wants it, for a fence in the flow through `components`:
 *
 *   function CodeBlock({ element: { text, attrs } }) {
 *     return attrs?.language === 'mermaid'
 *       ? <Mermaid source={text} />
 *       : <Code content={text} language={attrs?.language} />
 *   }
 *   <Prose content={content} block={block} components={{ codeBlock: CodeBlock }} />
 *
 * ## What a reader meets
 *
 * Mermaid draws by measuring text in a browser, so neither a static build nor a
 * host's prerender can run it. The prerendered page and the browser's first render
 * therefore hold the source, as a code block, and the two agree; that is also what
 * a reader without JavaScript and a crawler read, and it is readable. When the
 * block comes within 400px of the view, what draws it loads (`./draw.js`: the
 * colours and the frame) and then the engine, each once for the visit, and the
 * picture replaces the code when it is ready. Until then this module and the
 * engine's address are all a page carries of it: a page with no diagram loads
 * neither. The page does move at that moment, by the difference in height (a
 * layout shift of 0.04 for a diagram near the top of a `docs` page, measured),
 * mostly out of sight, since the margin lets a block further down be drawn before
 * it is reached.
 *
 * A diagram the engine can't draw stays code, with a note in the console, which
 * also covers a syntax error mid-edit and a CDN that can't be reached.
 *
 * ## Colours
 *
 * Read from the section's tokens where the diagram sits, so it follows `theme.yml`,
 * the section's context and the visitor's scheme, and is drawn again when the
 * scheme changes. An image can't inherit CSS variables, and Mermaid's theme reads
 * only hex, which is why they are resolved here. A diagram can still choose its own:
 * a `classDef` for its nodes, or a `%%{init}%%` that names a theme. Mermaid ignores
 * `themeVariables` there unless the line names a theme too (all measured).
 *
 * The labels use the system's font: a picture can't reach a site's web fonts, and
 * the engine must measure the font that will show. See `./sandbox.js` for why the
 * picture is a picture at all.
 *
 * @module @uniweb/kit/styled/Mermaid
 */

import React, { useEffect, useState } from 'react'
import { useInView } from '../../hooks/useInView.js'
import { Code } from '../Section/renderers/Code.jsx'
import { Enlargeable } from '../Enlargeable/index.jsx'
import { mermaidUrl } from './engine.js'

/** What draws a diagram (`./draw.js`), once it has loaded, and the promise of it until then. */
let drawing = null
let loading = null

/**
 * The module that draws a diagram, loaded the first time one comes near the view and kept for the
 * visit. A dynamic import, so a foundation's build gives it a file of its own.
 *
 * @returns {Promise<typeof import('./draw.js')>}
 */
function loadDrawing() {
  loading ||= import('./draw.js').then((module) => (drawing = module))
  return loading
}

/** What each source last looked like, so coming back to a page doesn't redraw its code first. */
const lastPicture = new Map()

/**
 * Mermaid — one diagram, from its source.
 *
 * @param {Object} props
 * @param {string} props.source - the diagram's text
 * @param {string} [props.alt] - what the picture says, for someone who can't see it.
 *   Otherwise the diagram's own `accTitle` and `accDescr`, else its source
 * @param {string} [props.className] - classes on the `<figure>`
 * @param {boolean} [props.enlarge=true] - offer to open it larger when the page shows it smaller than
 *   it was drawn. It opens at no less than 75% of that, 12px for its labels, and past that the reader scrolls
 *
 * @example
 * // A fence in a named slot: ```mermaid:flow, declared as `flow` in meta.js
 * <Mermaid source={content.data.flow} />
 */
export function Mermaid({ source = '', alt, className, enlarge = true, ...props }) {
  const { ref, inView, entry } = useInView({ rootMargin: '400px', triggerOnce: true })
  const [picture, setPicture] = useState(() => {
    const last = lastPicture.get(source)
    return last ? { source, ...last } : null
  })
  const [schemeChanges, setSchemeChanges] = useState(0)

  // Another component's `useAppearance` moves the scheme by the class on <html>, which is
  // all this can see of it. What it draws is cached by colours, so nothing else redraws.
  useEffect(() => {
    if (!inView) return
    const watcher = new MutationObserver(() => setSchemeChanges((n) => n + 1))
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => watcher.disconnect()
  }, [inView])

  const element = entry?.target
  useEffect(() => {
    if (!inView || !element || !source.trim()) return
    let live = true
    const draw = ({ drawDiagram, themeAt }) =>
      live ? drawDiagram(source, themeAt(element), element.clientWidth, mermaidUrl()) : null
    // Once what draws has loaded, a diagram is asked for at once; the first waits for it to load.
    let asked
    try {
      asked = drawing ? Promise.resolve(draw(drawing)) : loadDrawing().then(draw)
    } catch (error) {
      asked = Promise.reject(error)
    }
    asked
      .catch((error) => {
        // What draws it didn't load (the network, mid-visit): the block stays code, as for an engine that can't.
        console.warn('[Mermaid] Kept as code:', error?.message || error)
        return null
      })
      .then((drawn) => {
        if (!live) return
        if (drawn) lastPicture.set(source, drawn)
        setPicture(drawn ? { source, ...drawn } : null)
      })
    return () => {
      live = false
    }
  }, [inView, element, source, schemeChanges])

  // A picture made for other text isn't drawn: the block shows its source until its own arrives.
  const current = picture?.source === source ? picture : null

  return (
    <figure ref={ref} data-kind="diagram" className={className} {...props}>
      {current ? (
        <Enlargeable minScale={0.75} disabled={!enlarge}>
          <img
            src={current.src}
            alt={alt || current.label || source}
            width={current.width}
            height={current.height}
            style={{ display: 'block', maxWidth: '100%', height: 'auto' }}
          />
        </Enlargeable>
      ) : (
        // Plain, since it stands only until the picture arrives: no highlighter loads for it.
        <Code content={source} language="mermaid" highlight={false} />
      )}
    </figure>
  )
}

export default Mermaid
