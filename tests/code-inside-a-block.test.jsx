/**
 * What a block holds has its colours whatever else the page shows, and however slow the device is.
 *
 * Shiki's Markdown colours a page's frontmatter and its fences with grammars it doesn't bring, so
 * a Markdown example had them only where another block had loaded them, and only when that one came
 * first. The site reads the same code in every order here, and gets the same colours.
 *
 * It runs real Shiki, on the grammars the installed release holds, in place of the ones a page
 * fetches.
 *
 * @vitest-environment jsdom
 */

import React from 'react'
import { cleanup, render, waitFor } from '@testing-library/react'

const asked = vi.hoisted(() => [])
const written = vi.hoisted(() => [])

vi.mock('../src/styled/Section/renderers/shiki-corpus.js', async (importOriginal) => {
  const { readdirSync } = await import('node:fs')
  const { createRequire } = await import('node:module')
  const { dirname, join } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const shiki = createRequire(import.meta.url).resolve('shiki/core')
  const at = (pkg, one) => dirname(createRequire(shiki).resolve(`@shikijs/${pkg}/${one}`))
  const read = async (dir, name) => {
    if (!readdirSync(dir).includes(`${name}.mjs`)) throw new Error(`no ${name}`)
    return (await import(/* @vite-ignore */ pathToFileURL(join(dir, `${name}.mjs`)).href)).default
  }
  return {
    ...(await importOriginal()),
    loadGrammar: (name) => {
      asked.push(name)
      return read(at('langs', 'yaml'), name)
    },
    loadThemeByName: (name) => read(at('themes', 'github-dark'), name),
  }
})

// The syntax each pattern is asked for in, where kit asks: Shiki's own engine doesn't go through this.
vi.mock('shiki/engine/javascript', async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    defaultJavaScriptRegexConstructor: (pattern, options) => {
      written.push(options.target)
      return real.defaultJavaScriptRegexConstructor(pattern, options)
    },
  }
})

const FRONTMATTER = '---\ntype: Hero\ncount: 3\n---\n\n# Welcome\n'
const FENCE = '![The stack](/stack.png)\n\n```yaml:overview\nlayers:\n  - name: site\n    count: 3\n```\n'
const JSX_FENCE = '# A component\n\n```jsx\nexport const Hero = () => <h1 id="a">Hi</h1>\n```\n'
const VUE = '<template>\n  <p>Hi</p>\n</template>\n\n<style lang="scss">\n$ink: #111;\n.a { .b { color: $ink; } }\n</style>\n'
const YAML = 'name: site\ncount: 3\n'

// A page of its own each time: the highlighter is the page's, and keeps the grammars it has.
let Code, languagesInside
beforeEach(async () => {
  asked.length = written.length = 0
  vi.resetModules()
  ;({ Code, languagesInside } = await import('../src/styled/Section/renderers/Code.jsx'))
})
afterEach(cleanup)

/** Draw one block, and read its tokens once it is highlighted: each piece of text and its colour. */
async function colours(content, language) {
  const { container } = render(<Code content={content} language={language} />)
  await waitFor(() => expect(container.querySelector('code .line')).toBeTruthy(), { timeout: 8000 })
  return [...container.querySelectorAll('code .line > span')].map((s) => [s.textContent, s.style.color])
}

const colourOf = (tokens, text) => tokens.find(([t]) => t.trim() === text)?.[1]

describe('a Markdown example', () => {
  it('has its frontmatter in YAML’s colours, on a page with no YAML block', async () => {
    const tokens = await colours(FRONTMATTER, 'markdown')
    const yaml = await colours('type: Hero\ncount: 3\n', 'yaml')
    expect(colourOf(yaml, 'count')).toBeTruthy()
    expect(colourOf(tokens, 'count')).toBe(colourOf(yaml, 'count'))
    expect(colourOf(tokens, '3')).toBe(colourOf(yaml, '3'))
  })

  it.each([
    ['a fence, with a name after its language', FENCE, 'yaml', YAML],
    ['frontmatter', FRONTMATTER, 'yaml', YAML],
    ['a fence whose language Markdown draws under another name', JSX_FENCE, 'javascript', 'const a = 1'],
  ])('%s: the same colours before and after another block brings the language', async (_, code, language, other) => {
    const alone = await colours(code, 'markdown')
    await colours(other, language)
    expect(await colours(code, 'markdown')).toEqual(alone)
  })

  it('keeps its own colours when a fence names a language there is no grammar for', async () => {
    const tokens = await colours('# Title\n\n```nosuchlanguage\na: 1\n```\n', 'markdown')
    expect(new Set(tokens.map(([, colour]) => colour)).size).toBeGreaterThan(1)
    expect(asked).toContain('nosuchlanguage')
  })

  it('asks for a grammar once, however many fences name it', async () => {
    await colours(`${FENCE}\n${FENCE}\n${FENCE}`, 'md')
    expect(asked.filter((name) => name === 'yaml')).toHaveLength(1)
  })
})

describe('a component file', () => {
  it('has the colours of the language its style names, whatever else the page shows', async () => {
    const alone = await colours(VUE, 'vue')
    await colours('$a: 1;', 'scss')
    expect(await colours(VUE, 'vue')).toEqual(alone)
  })
})

describe('a line of code', () => {
  const CODE = "await signpost.identify({ id: 'u_42', plan: 'pro' })\nconst next = await load()\n"
  afterEach(() => vi.restoreAllMocks())

  it('has all its colours on a device that takes a second over every word', async () => {
    const quick = await colours(CODE, 'js')
    expect(quick.length).toBeGreaterThan(8)
    vi.resetModules()
    ;({ Code } = await import('../src/styled/Section/renderers/Code.jsx'))
    let now = 0
    vi.spyOn(Date, 'now').mockImplementation(() => (now += 1000))
    expect(await colours(CODE, 'js')).toEqual(quick)
  })

  it('is plain when it is too long to colour, and leaves the lines around it their colours', async () => {
    const long = `const data = "${'x'.repeat(2000)}"`
    const tokens = await colours(`const a = 1\n${long}\nconst b = 2`, 'js')
    expect(tokens.filter(([text]) => text.includes('xxx'))).toEqual([[long, '']])
    const [first, last] = [tokens.find(([text]) => text.trim() === '1'), tokens.find(([text]) => text.trim() === '2')]
    expect(first[1]).toBeTruthy()
    expect(last[1]).toBe(first[1])
  })
})

describe('in Safari’s engine', () => {
  const in_ = async (vendor, content, language) => {
    vi.resetModules()
    written.length = 0
    vi.spyOn(navigator, 'vendor', 'get').mockReturnValue(vendor)
    ;({ Code } = await import('../src/styled/Section/renderers/Code.jsx'))
    return colours(content, language)
  }
  afterEach(() => vi.restoreAllMocks())

  // Haskell has patterns that can be written only in the newest syntax. YAML has one for its comments
  // that can be written only roughly in the older one: a dash or an accent would take their colour.
  it.each([
    ['javascript', "await signpost.identify({ id: 'u_42' })\nconst next = /[a-z]+/i.test(name) // so\n"],
    ['css', '@media (min-width: 40rem) {\n  .card > a:hover { color: #0a0; margin: 1px auto }\n}\n'],
    ['php', "<?php\nfunction total(array $all): int { return array_sum($all) ?? 0; }\necho TRUE, 'a';\n"],
    ['yaml', '# menus — le café\nname: site # déjà\ncount: 3\n', 'and as before'],
    ['haskell', 'module Main where\n\nmain :: IO ()\nmain = mapM_ print [1 .. 3] -- so\n', 'and as before'],
  ])('%s: patterns it is slow to compile are written another way, and the colours are the same', async (language, code, both) => {
    const elsewhere = await in_('Google Inc.', code, language)
    expect(written).toEqual([])
    expect(new Set(elsewhere.map(([, colour]) => colour)).size).toBeGreaterThan(2)
    expect(await in_('Apple Computer, Inc.', code, language)).toEqual(elsewhere)
    expect(written).toContain('ES2018')
    if (both) expect(written).toContain('auto')
  })

  it('colours the code where nothing names the engine, as in Node', async () => {
    const drawn = await in_(undefined, 'const total = 1 // so\n', 'javascript')
    expect(new Set(drawn.map(([, colour]) => colour)).size).toBeGreaterThan(2)
    expect(written).toEqual([])
  })
})

describe('languagesInside', () => {
  it('reads a Markdown page’s frontmatter and fences', () => {
    expect(languagesInside('---\na: 1\n---\n\n```js\n```\n\n- item\n\n  ~~~Bash\n  ~~~\n\n> ```css\n> ```\n', 'markdown')).toEqual(['yaml', 'js', 'bash', 'css'])
  })

  it('takes no rule across the page, plain text or unnamed fence for one', () => {
    expect(languagesInside('# T\n\n---\n\n```\nplain\n```\n\n```text\nplain\n```\n', 'markdown')).toEqual([])
  })

  it('gives an MDX page the JSX it is written in', () => {
    expect(languagesInside('# T\n\n<Note>Hi</Note>\n', 'mdx')).toEqual(['tsx'])
  })

  it('CONTROL — a block that holds no other language asks for none', () => {
    expect(languagesInside('// ```yaml\nconst a = "<style lang=\\"scss\\">"\n', 'javascript')).toEqual([])
    expect(languagesInside('---\na: 1\n', 'yaml')).toEqual([])
    expect(languagesInside('<html lang="en"></html>', 'html')).toEqual([])
  })
})
