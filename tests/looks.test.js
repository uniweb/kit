/**
 * kit's looks.css: Tailwind's default scales made to follow the standard look variables, for a
 * foundation that chooses to import it. What it promises, held here:
 *   - at 1, or unset, every value it declares is Tailwind's own, so importing it changes nothing;
 *   - a size the foundation sets in its own `@theme` stays its own, before or after the import;
 *   - it reads only `shape`, `depth`, `type-lines` and `type-weight`, and never heading sizes,
 *     letter-spacing or spacing;
 *   - kit's prose follows `type-lines` only through `--prose-lines`, and its headings' weights
 *     `type-weight` only through `--prose-heading-weight`, which only this file binds.
 * The computed values, in Chromium and WebKit, were measured when it was written (2026-11-29): at
 * shape 2, depth 2 and type-lines 1.12 the corners double, `md:` variants included, shadows double in
 * size and darkness with their colours and opacities kept, and line heights grow by 12%.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { compile } from 'tailwindcss'

const require = createRequire(import.meta.url)
const at = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const looks = at('../src/looks.css')
const code = looks.replace(/\/\*[\s\S]*?\*\//g, '')
const pkg = JSON.parse(at('../package.json'))
const files = {
  tailwindcss: require.resolve('tailwindcss/index.css'),
  looks: fileURLToPath(new URL('../src/looks.css', import.meta.url)),
  prose: fileURLToPath(new URL('../src/prose-tokens.css', import.meta.url)),
}
const tailwindTheme = readFileSync(require.resolve('tailwindcss/theme.css'), 'utf8')

/** Each variable a block declares, by name. */
const declared = (css) => Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.replace(/\s+/g, ' ').trim()]))
const ours = declared(code)

/** A value as it is at 1: each `var(--x, 1)` read as 1, each number-only `calc()` worked out. */
function atOne(value) {
  let v = value.replace(/var\(--(shape|depth|type-lines), 1\)/g, '1')
  const work = (expr) => {
    const tokens = expr.trim().split(/\s+/)
    let total = parseFloat(tokens[0])
    const unit = tokens[0].replace(/^-?[\d.]+/, '')
    for (let i = 1; i < tokens.length; i += 2) {
      const n = parseFloat(tokens[i + 1])
      total = tokens[i] === '*' ? total * n : total / n
    }
    return `${Number(total.toFixed(6))}${unit}`
  }
  for (let prev; prev !== v; ) {
    prev = v
    v = v.replace(/calc\(([^()]+)\)/g, (_, expr) => (/^[-\d.a-z\s*/]+$/.test(expr) ? work(expr) : `calc(${expr})`))
  }
  return v.replace(/\s+/g, ' ').trim()
}

async function build(candidates, { before = '', after = '', withLooks = true, prose = false } = {}) {
  const input = `@import "tailwindcss";\n${before}\n${prose ? `@import "${files.prose}";` : ''}\n${withLooks ? `@import "${files.looks}";` : ''}\n${after}`
  const compiler = await compile(input, {
    base: process.cwd(),
    loadStylesheet: async (id) => {
      const path = id === 'tailwindcss' ? files.tailwindcss : id
      return { path, base: process.cwd(), content: readFileSync(path, 'utf8') }
    },
  })
  return compiler.build(candidates)
}

describe('an import a foundation chooses', () => {
  it('is published as @uniweb/kit/looks.css', () => {
    expect(pkg.exports['./looks.css']).toBe('./src/looks.css')
  })

  it("declares Tailwind's scales as Tailwind does, in `@theme default`, never a plain `@theme`", () => {
    expect(code).toMatch(/@theme default \{/)
    expect(code).not.toMatch(/@theme\s*\{/)
  })
})

describe("at 1, or unset, it is Tailwind's own", () => {
  it("gives every value it declares Tailwind's own value at 1", () => {
    const theirs = declared(tailwindTheme)
    const scales = Object.keys(ours).filter((name) => !['--prose-lines', '--prose-heading-weight'].includes(name))
    expect(scales.length).toBeGreaterThan(35)
    for (const name of scales) {
      expect(theirs, `${name} is one of Tailwind's own`).toHaveProperty(name)
      expect(atOne(ours[name]), name).toBe(atOne(theirs[name]))
    }
  })

  it('reads each variable with 1 as its fallback', () => {
    const reads = [...code.matchAll(/var\(--(shape|depth|type-lines)(,[^)]*)?\)/g)]
    expect(reads.length).toBeGreaterThan(80)
    for (const [read, , fallback] of reads) expect(fallback?.trim(), read).toBe(', 1')
  })

  it('sets the base line height as preflight does, times type-lines', () => {
    expect(code).toMatch(/@layer base \{\s*html,\s*:host \{\s*line-height: calc\(1\.5 \* var\(--type-lines, 1\)\);/)
  })
})

describe('what it leaves to the foundation', () => {
  it('reads no variable but shape, depth, type-lines and type-weight: never heading sizes, letter-spacing or spacing', () => {
    const read = new Set([...code.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name))
    expect([...read].sort()).toEqual(['--depth', '--shape', '--type-lines', '--type-weight'])
    // A weight is added to, so it falls back to 0, where kit's own weights stay.
    expect([...code.matchAll(/var\(--type-weight(,[^)]*)?\)/g)].map(([, fallback]) => fallback?.trim())).toEqual([', 0'])
  })

  it('declares no text size, and no line height of the large ones, which are headings as often as not', () => {
    for (const name of Object.keys(ours)) {
      expect(name).not.toMatch(/^--text-[\w]+$/)
      expect(name).not.toMatch(/^--text-(xl|[2-9]xl)--line-height$/)
    }
  })

  it("keeps a size the foundation sets in its own @theme, before or after the import", async () => {
    const own = '@theme { --radius-lg: 10px; --leading-relaxed: 1.8; }'
    for (const place of ['before', 'after']) {
      const css = await build(['rounded-lg', 'leading-relaxed', 'rounded-xl'], { [place]: own })
      expect(css, place).toMatch(/--radius-lg: 10px;/)
      expect(css, place).toMatch(/--leading-relaxed: 1\.8;/)
      // Its other steps still follow.
      expect(css, place).toMatch(/--radius-xl: calc\(0\.75rem \* var\(--shape, 1\)\);/)
    }
  })

  it('makes the bare rounded and shadow follow too, as Tailwind declares them', async () => {
    const css = await build(['rounded', 'shadow'])
    expect(css).toMatch(/\.rounded \{\s*border-radius: calc\(0\.25rem \* var\(--shape, 1\)\);/)
    expect(css).toMatch(/\.shadow \{[^}]*calc\(1px \* var\(--depth, 1\)\)/)
  })
})

describe("kit's prose", () => {
  it('follows type-lines through --prose-lines, which only looks.css binds', async () => {
    const withLooks = await build(['prose'], { prose: true })
    expect(withLooks).toMatch(/--prose-lines: var\(--type-lines, 1\);/)
    expect(withLooks).toMatch(/line-height: var\(--prose-leading, calc\(var\(--_prose-leading\) \* var\(--prose-lines, 1\)\)\);/)
    // Without it, prose-tokens.css reads the multiplier and nothing sets it, whatever a site writes.
    const alone = await build(['prose'], { prose: true, withLooks: false })
    expect(alone).not.toMatch(/--prose-lines:/)
    expect(alone).not.toMatch(/--type-lines/)
  })

  it("adds type-weight to its headings' weights through --prose-heading-weight, which only looks.css binds", async () => {
    const withLooks = await build(['prose'], { prose: true })
    expect(withLooks).toMatch(/--prose-heading-weight: var\(--type-weight, 0\);/)
    // Each heading at its level's own weight plus the step, and its bold words a step above it: at
    // 0 the weights are kit's own (h1 800, h2 700, the rest 600; bold words 100 more).
    const rule = (selector) => withLooks.match(new RegExp(`\\.prose :where\\(${selector}\\):not\\(:where\\(\\.not-prose, \\.not-prose \\*\\)\\) \\{([^}]*)\\}`))?.[1] ?? ''
    const headings = rule('h1, h2, h3, h4, h5, h6')
    expect(headings).toMatch(/--_prose-weight: 600;/)
    expect(headings).toMatch(/font-weight: calc\(var\(--_prose-weight\) \+ var\(--prose-heading-weight, 0\)\);/)
    expect(rule('h1')).toMatch(/--_prose-weight: 800;/)
    expect(rule('h2')).toMatch(/--_prose-weight: 700;/)
    for (const level of ['h1', 'h2', 'h3', 'h4, h5, h6']) expect(rule(level), level).not.toMatch(/font-weight/)
    expect(rule(':is\\(h1, h2, h3, h4, h5, h6\\) strong')).toMatch(/font-weight: calc\(var\(--_prose-weight\) \+ 100 \+ var\(--prose-heading-weight, 0\)\);/)
    // Without it, nothing sets the step, whatever a site writes; and no rule sets a heading's
    // letter-spacing, which stays the foundation's.
    const alone = await build(['prose'], { prose: true, withLooks: false })
    expect(alone).not.toMatch(/--prose-heading-weight:/)
    expect(alone).not.toMatch(/--type-weight|--type-letters/)
    expect(withLooks).not.toMatch(/--type-letters/)
    expect(alone).not.toMatch(/:where\(h[1-6][^)]*\)[^{]*\{[^}]*letter-spacing/)
  })
})
