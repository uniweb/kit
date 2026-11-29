/**
 * The design layer's scales (`src/design-layer.css`), which a foundation imports to honour a site's
 * `shape`, `depth`, `space` and `type`. The theme writes `--uw-shape: var(--uw-shape-round)` for a site
 * that chose `shape: round` (@uniweb/theming's design-layer.js), so the names of the steps here are
 * the names a site writes.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const css = readFileSync(fileURLToPath(new URL('../src/design-layer.css', import.meta.url)), 'utf8')
const steps = (dimension) => [...css.matchAll(new RegExp(`--uw-${dimension}-([a-z]+):\\s*([0-9.]+);`, 'g'))].map(([, name, value]) => [name, Number(value)])

describe("the design layer's scales", () => {
  it('names the steps a site writes, in order', () => {
    expect(steps('shape').map(([name]) => name)).toEqual(['square', 'sharp', 'soft', 'round'])
    expect(steps('depth').map(([name]) => name)).toEqual(['none', 'light', 'medium', 'strong'])
    expect(steps('space').map(([name]) => name)).toEqual(['compact', 'comfortable', 'spacious'])
    expect(steps('headings').map(([name]) => name)).toEqual(['modest', 'standard', 'dramatic'])
    expect(steps('lines').map(([name]) => name)).toEqual(['tight', 'normal', 'relaxed'])
  })

  it("gives each default step 1, so choosing it changes nothing", () => {
    const value = (dimension, step) => Object.fromEntries(steps(dimension))[step]
    expect(value('shape', 'soft')).toBe(1)
    expect(value('depth', 'medium')).toBe(1)
    expect(value('space', 'comfortable')).toBe(1)
    expect(value('headings', 'standard')).toBe(1)
    expect(value('lines', 'normal')).toBe(1)
  })

  it("reads each choice with 1 as its fallback, so a site that chooses nothing gets Tailwind's own scales", () => {
    const reads = [...css.matchAll(/var\(--uw-(shape|depth|space|headings|lines)(,[^)]*)?\)/g)]
    expect(reads.length).toBeGreaterThan(30)
    for (const [read, , fallback] of reads) expect(fallback?.trim(), read).toBe(', 1')
  })

  it("keeps a shadow's colour variable, so a colour utility still colours it", () => {
    const shadows = [...css.matchAll(/--shadow-[a-z0-9]+:([^;]+);/g)].map(([, value]) => value)
    expect(shadows).toHaveLength(7)
    for (const value of shadows) expect(value).toMatch(/var\(--tw-shadow-color, rgb\(0 0 0 \/ calc\(/)
  })
})
