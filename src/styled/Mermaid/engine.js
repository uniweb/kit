/**
 * Which Mermaid draws, and where it comes from: one exact release, from the corpus base Shiki's
 * grammars come from (`shiki-corpus.js`), so a host that mirrors npm packages for code highlighting
 * mirrors this one beside them.
 *
 * It stays with `<Mermaid>`, which reads the address as the page renders and hands it to the frame
 * (`./sandbox.js`). What draws loads later (`./draw.js`), and so imports nothing a page's other code
 * has: a foundation's build gives it a file of its own and keeps the foundation's entry whole.
 *
 * @module @uniweb/kit/styled/Mermaid/engine
 */

import { corpusBase } from '../Section/renderers/shiki-corpus.js'

/**
 * The Mermaid release kit draws with. An exact version, so a page draws what was
 * tested and a compromised new release reaches nobody. Moving it is a decision: try
 * a candidate on real diagrams in real browsers first, since no unit test can draw.
 */
export const MERMAID_VERSION = '12.2.0'

/** The engine's address on the corpus. */
export function mermaidUrl() {
  return `${corpusBase()}/mermaid@${MERMAID_VERSION}/dist/mermaid.esm.min.mjs`
}
