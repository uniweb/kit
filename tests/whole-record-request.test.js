/**
 * `useWholeRecord` must not decide a record's address itself.
 *
 * History, because it explains every assertion here. This hook is the half of
 * per-record fetching that runs *outside* a `[slug]` page. It began by
 * composing `/_data/…` by hand while the build wrote `/data/…`, so it was
 * broken on every lane and nothing failed, because it has no call site in this
 * workspace. That was fixed by sharing the path helper — and the fix left the
 * deeper problem in place: it still decided the address.
 *
 * Deciding it here was wrong three ways. It returned the per-record file for
 * ANY collection, though the build only writes that file for a `deferred:` one
 * (a guaranteed 404 otherwise). It could not see a host's live record lane at
 * all. And its hand-rolled `{slug}` replace ignored a route whose param is
 * named anything else.
 *
 * So the invariant is no longer "share the prefix" but the stronger one it was
 * reaching for: **this module composes no address at all.** It asks the same
 * resolution the runtime and the prerenderer ask, and a fourth answer computed
 * here would be a fourth thing to drift.
 */

import { readFileSync } from 'node:fs'
import { recordDataUrl } from '@uniweb/core'
import { buildDetailRequest } from '../src/hooks/useWholeRecord.js'

const withConfig = (config, fn) => {
  const prev = globalThis.uniweb
  globalThis.uniweb = { activeWebsite: { config } }
  try {
    return fn()
  } finally {
    globalThis.uniweb = prev
  }
}

describe('useWholeRecord request building', () => {
  // ⭐ Every compiled query has a per-record file since 2026-09-27 — its list holds briefs, the
  // file the record whole. ⛔ Until then only a `deferred:` query had one, and this asked for nothing.
  it('resolves a compiled query without `deferred:` to its per-record file too', () => {
    const request = withConfig({ queries: { articles: {} } }, () =>
      buildDetailRequest({ $name: 'design-tips' }, 'articles')
    )
    expect(request.path).toBe(recordDataUrl('articles', 'design-tips'))
  })

  it('resolves a deferred collection to the per-record file the build wrote', () => {
    const request = withConfig({ queries: { articles: { deferred: ['body'] } } }, () =>
      buildDetailRequest({ $name: 'design-tips' }, 'articles')
    )
    // Compared against the shared helper, never a literal: renaming the
    // convention in one place must keep this passing, and re-inlining a copy
    // here must fail it.
    expect(request).toMatchObject({
      path: recordDataUrl('articles', 'design-tips'),
      as: 'articles',
    })
    // and what every detail request now carries beside its address: what it asks
    // for (the full record, for the record index) and the route context the
    // fetcher keys a single-record response on
    expect(request.whole).toBe(true)
    expect(request.dynamicContext).toEqual({ paramName: 'slug', paramValue: 'design-tips' })
    expect(request.query).toBe('articles')
  })

  it('asks an external query\'s `record:` request, with its own transform (detailUrl retired 2026-09-13)', () => {
    const request = withConfig(
      { queries: { articles: { url: 'https://api.test/a', transform: 'results', record: { url: 'https://api.test/a/{slug}', transform: 'data' } } } },
      () => buildDetailRequest({ $name: 'design-tips' }, 'articles')
    )
    expect(request).toMatchObject({ url: 'https://api.test/a/design-tips', transform: 'data', whole: true })
  })

  it('reaches a host\'s question door, which it previously could not see', () => {
    // The service needs a locale to be asked in; the page's website supplies it.
    const prev = globalThis.uniweb
    globalThis.uniweb = { activeWebsite: {
      config: { services: { records: '/_records/_query/{locale}' }, queries: { articles: { schema: '@std/article' } } },
      getActiveLocale: () => 'en',
    } }
    try {
      const request = buildDetailRequest({ $name: 'design-tips' }, 'articles')
      // the record is the query's set narrowed by `match` — the handle — asked in full
      expect(request).toMatchObject({ ask: '/_records/_query/en', schema: '@std/article', as: 'articles', whole: true, narrow: { match: { $name: 'design-tips' } } })
      expect(request).not.toHaveProperty('match')
      expect(request).not.toHaveProperty('where')
      expect(request).not.toHaveProperty('endpoint')
    } finally { globalThis.uniweb = prev }
  })

  it('carries the query name as the binding key, so it shares the cache key', () => {
    const request = withConfig({ queries: { articles: { deferred: ['body'] } } }, () =>
      buildDetailRequest({ $name: 'x' }, 'articles')
    )
    expect(request.as).toBe('articles')
  })

  it('skips without a record, a slug, or a collection', () => {
    expect(buildDetailRequest(null, 'articles')).toBeNull()
    expect(buildDetailRequest(undefined, 'articles')).toBeNull()
    expect(buildDetailRequest({ $name: 'x' }, undefined)).toBeNull()
    expect(buildDetailRequest({ title: 'no slug' }, 'articles')).toBeNull()
  })

  it('composes no URL of its own', () => {
    // The invariant, asserted structurally: every address this module can
    // return comes from the shared resolution, so the source carries no path
    // literal and no string concatenation of one.
    const src = readFileSync(
      new URL('../src/hooks/useWholeRecord.js', import.meta.url),
      'utf8'
    )
    const code = src.replace(/\/\*\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    expect(code).not.toContain('/data/')
    expect(code).not.toContain('recordDataUrl')
  })
})

describe('the param is the SITE\'s, not the hook\'s', () => {
  const deferredCfg = { queries: { articles: { deferred: ['body'] } } }
  const withSite = (extra, fn) => {
    const prev = globalThis.uniweb
    globalThis.uniweb = { activeWebsite: { config: deferredCfg, ...extra } }
    try { return fn() } finally { globalThis.uniweb = prev }
  }

  it('reads the field the site\'s own [param] template routes by', () => {
    // A site routing `[id]`: the hook must address the record the way the page
    // it links to does — by `id` — while the per-record FILE is still named by
    // the record's slug.
    const request = withSite(
      { recordPageFor: (key) => (key === 'articles' ? { route: '/blog/:id', paramName: 'id' } : null) },
      () => buildDetailRequest({ id: 7, $name: 'design-tips' }, 'articles')
    )
    expect(request).toMatchObject({ path: recordDataUrl('articles', 'design-tips'), as: 'articles' })
    expect(request.dynamicContext).toEqual({ paramName: 'id', paramValue: '7' })
  })

  it('an explicit options.param wins over the site\'s template', () => {
    const request = withSite(
      { recordPageFor: () => ({ route: '/blog/:id', paramName: 'id' }), services: undefined },
      () => buildDetailRequest({ id: 7, $name: 'design-tips', code: 'X1' }, 'articles', { param: 'code' })
    )
    expect(request).toMatchObject({ path: recordDataUrl('articles', 'design-tips'), as: 'articles' })
    expect(request.dynamicContext).toEqual({ paramName: 'code', paramValue: 'X1' })
  })

  it('on the door the routed field narrows the question — `match` on that field (2026-09-11)', () => {
    const prev = globalThis.uniweb
    globalThis.uniweb = { activeWebsite: {
      config: { services: { records: '/_records/_query/{locale}' }, queries: { articles: { schema: '@std/article' } } },
      getActiveLocale: () => 'en',
    } }
    try {
      const request = buildDetailRequest({ id: 7, $name: 'design-tips' }, 'articles', { param: 'id' })
      // ⛔ This narrowed `$name == '7'` until 2026-09-11 — the handle key with the
      // routed field's value, which no record could match. `[id]` matches `id`.
      expect(request).toMatchObject({ ask: '/_records/_query/en', narrow: { match: { id: '7' } }, dynamicContext: { paramName: 'id', paramValue: '7' } })
    } finally { globalThis.uniweb = prev }
  })

  it('a record without the routed field is skipped, as a record without a slug was', () => {
    const request = withSite(
      { recordPageFor: () => ({ route: '/blog/:id', paramName: 'id' }) },
      () => buildDetailRequest({ $name: 'design-tips' }, 'articles')
    )
    expect(request).toBeNull()
  })

  it('CONTROL — with no template and no option the default is still slug', () => {
    const request = withConfig(deferredCfg, () => buildDetailRequest({ $name: 'design-tips' }, 'articles'))
    expect(request).toMatchObject({ path: recordDataUrl('articles', 'design-tips'), as: 'articles' })
  })
})


describe('the handle on a live record is `$name`', () => {
  const askCfg = {
    queries: { articles: { schema: '@std/article' } },
    services: { records: '/_records/_query/{locale}' },
  }
  const withDoor = (fn) => {
    const prev = globalThis.uniweb
    globalThis.uniweb = { activeWebsite: { config: askCfg, getActiveLocale: () => 'en' } }
    try { return fn() } finally { globalThis.uniweb = prev }
  }
  it('addresses an asked record by its $name, which is what a [slug] page matches', () => {
    const request = withDoor(() => buildDetailRequest({ $name: 'ada', $uuid: 'u1' }, 'articles'))
    expect(request).not.toBeNull()
    expect(request.dynamicContext).toMatchObject({ paramName: 'slug', paramValue: 'ada' })
    expect(request.narrow).toEqual({ match: { $name: 'ada' } })
    expect(request.where).toBeUndefined()
  })
  // ⛔ Until 2026-12-27 a record with no `$name` was skipped, so the card a list held came back as if it
  // were the whole record. A record in no folder of the site's has none, and the service knows it by its
  // identity, as a `[uuid]` page does.
  it('a record with no $name is asked for by its $uuid — never by a `slug` field, which is not its handle', () => {
    const request = withDoor(() => buildDetailRequest({ $uuid: 'u1', slug: 'x' }, 'articles'))
    expect(request).toMatchObject({ ask: '/_records/_query/en', whole: true, narrow: { match: { $uuid: 'u1' } } })
    expect(request.dynamicContext).toEqual({ paramName: 'uuid', paramValue: 'u1' })
  })
  it('CONTROL — with neither, there is nothing to ask for it by', () => {
    expect(withDoor(() => buildDetailRequest({ slug: 'x', title: 'x' }, 'articles'))).toBeNull()
  })
  it('a site with no records service has no request by identity: its record files are named by $name', () => {
    expect(withConfig({ queries: { articles: {} } }, () => buildDetailRequest({ $uuid: 'u1', title: 'x' }, 'articles'))).toBeNull()
  })
})
