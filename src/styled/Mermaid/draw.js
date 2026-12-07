/**
 * What draws a diagram, which `./index.jsx` loads the first time one comes near the view, and keeps
 * for the visit: the colours read where it sits, and the sandboxed frame that runs the engine
 * (`./sandbox.js`).
 *
 * ⭐ None of it is on a page until a diagram is. A foundation that offers diagrams carries only
 * `<Mermaid>` itself, its source shown as code, and the engine's address (`./engine.js`); its build
 * gives this module a file of its own, which a page with no diagram never asks for. Until 2026-12-07
 * it was all imported with the component, so it was on every page of such a foundation.
 *
 * ⛔ IT IMPORTS NOTHING A PAGE'S OTHER CODE HAS — only `./sandbox.js`, which imports nothing. A module
 * it shared with the rest of the foundation would have to be exported from the foundation's entry, and
 * a library build keeps an entry's exports as they are, so it moves the foundation's code into a second
 * file the entry imports: a page would fetch two files, one after the other, where it fetched one
 * (measured on a foundation's build, 2026-12-07). That is why the engine's address is handed in.
 *
 * @module @uniweb/kit/styled/Mermaid/draw
 */

export { drawDiagram } from './sandbox.js'

let probe = null

/**
 * A CSS colour as hex, flattened over `ground` — any colour a token may hold,
 * `oklch()` and `color-mix()` included. A canvas answers in sRGB bytes, and a value
 * it can't read leaves the fill it started with, which is how that is noticed.
 *
 * @param {string} value
 * @param {string} ground - hex, what a translucent value sits on
 * @param {string} [fallback] - hex, for a value that isn't a colour
 * @returns {string}
 */
function toHex(value, ground, fallback = ground) {
  if (!value) return fallback
  probe ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const reads = (start) => {
    probe.fillStyle = start
    probe.fillStyle = value
    return probe.fillStyle !== start
  }
  // Two starts, since a value can be the colour either one started with.
  if (!reads('#000000') && !reads('#ffffff')) return fallback
  const fill = probe.fillStyle
  probe.fillStyle = ground
  probe.fillRect(0, 0, 1, 1)
  probe.fillStyle = fill
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`
}

/** Is this hex colour closer to black? Mermaid derives its shades by whether the ground is dark. */
function isDark(hex) {
  const n = parseInt(hex.slice(1), 16)
  return 0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) < 128
}

/**
 * Mermaid's `themeVariables`, from the tokens where the diagram sits. Only the ones
 * its `base` theme derives the rest from, plus the few it derives badly on a
 * neutral ground. No colour of kit's own: a page with no tokens takes its text colour
 * and a white ground.
 *
 * @param {Element} element
 * @returns {Object}
 */
export function themeAt(element) {
  const css = getComputedStyle(element)
  const token = (name) => css.getPropertyValue(name).trim()

  const section = toHex(token('--section') || css.backgroundColor, '#ffffff')
  const body = toHex(token('--body') || css.color, section, '#000000')
  const heading = toHex(token('--heading'), section, body)
  const subtle = toHex(token('--subtle'), section, body)
  const border = toHex(token('--border'), section, subtle)
  const card = toHex(token('--card'), section, section)
  const darkMode = isDark(section)

  const theme = {
    darkMode,
    background: section,
    // Nodes are cards on the section, and the base theme derives its other shapes from them.
    primaryColor: card,
    primaryTextColor: body,
    primaryBorderColor: border,
    // Subgraphs and labels stay on the section.
    secondaryColor: section,
    secondaryBorderColor: border,
    secondaryTextColor: body,
    tertiaryColor: section,
    tertiaryBorderColor: border,
    tertiaryTextColor: body,
    lineColor: subtle,
    textColor: body,
    titleColor: heading,
    edgeLabelBackground: section,
    noteBkgColor: card,
    noteTextColor: body,
    noteBorderColor: border,
  }

  // A chart's slices have to differ, which no shape above does, and carry the section's text:
  // the site's palette, in the steps that text reads on, neighbours apart.
  const steps = darkMode ? [800, 600, 700, 500, 900] : [200, 400, 300, 500, 100]
  const slices = ['primary', 'secondary'].flatMap((family) => steps.map((step) => token(`--${family}-${step}`)))
  slices.forEach((value, i) => {
    if (value) theme[`pie${i + 1}`] = toHex(value, section)
  })

  return theme
}
