/**
 * SectionBackground — the background the author set on a section, drawn by the runtime's own
 * renderer, for a component that places it itself.
 *
 * The runtime draws a section's background behind every section, so most components need
 * nothing. A component that paints its own — a hero with a built-in gradient, a background
 * that belongs inside a card — declares `background: 'self'` in its `meta.js`, and the runtime
 * then draws none. With this it can still draw what the author chose, wherever it wants,
 * without rebuilding the image, video, gradient and overlay handling.
 *
 * It fills the nearest positioned ancestor (`position: absolute; inset: 0`), so place it inside
 * an element with `position: relative`, before the content. The layer sits at `z-index: 0`, set on
 * the element, so a `className` can't lower it: raise the content above it (`relative z-10`).
 *
 * @param {Object} props
 * @param {Object} props.block - The section's block — its `block.background`, normalized by core
 * @param {string} [props.className] - Classes on the background layer, beside a named background's own
 *
 * @example
 * function Hero({ content, block }) {
 *   return (
 *     <section className="relative">
 *       <SectionBackground block={block} />
 *       <div className="relative z-10">…</div>
 *     </section>
 *   )
 * }
 */
export function SectionBackground({ block, className }) {
  const background = block?.background
  if (!background?.mode) return null
  const Renderer = globalThis.uniweb?.backgroundRenderer
  if (!Renderer) return null
  // ⭐ A named background a foundation draws (`backgrounds:` in its main.js, `className`, mode `art`)
  // carries its class in the background itself, and the component's classes join it, never replace
  // it. ⛔ Until 2026-11-28 `className={className}` replaced it, so a section drawing its own
  // background drew none of a foundation's art, the class gone from the layer.
  const classes = [background.className, className].filter(Boolean).join(' ')
  return <Renderer {...background} className={classes || undefined} />
}

export default SectionBackground
