/**
 * <StructuredData> — what a section shows, as JSON-LD: `@context` added, every `<` escaped so a
 * field holding `</script>` cannot end the script, empty values dropped at every depth; and the
 * `@id`s framework gives the page's nodes, for a section's node to point at [2026-11-28].
 */
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Website } from '@uniweb/core'
import { StructuredData, useStructuredDataIds, recordStructuredData } from '../src/index.js'

const json = (html) => html.match(/^<script type="application\/ld\+json">([\s\S]*)<\/script>$/)?.[1]

describe('StructuredData', () => {
  it('adds @context and drops what is empty, at every depth', () => {
    const html = renderToStaticMarkup(
      <StructuredData data={{ '@type': 'Event', name: 'Open house', description: '', location: { '@type': 'Place', address: null }, offers: [] }} />,
    )
    expect(JSON.parse(json(html))).toEqual({ '@context': 'https://schema.org', '@type': 'Event', name: 'Open house', location: { '@type': 'Place' } })
  })

  it('a field holding </script> cannot end the script, and reads back the same', () => {
    const answer = 'Yes.</script><script>alert(1)</script>'
    const html = renderToStaticMarkup(<StructuredData data={{ '@type': 'Answer', text: answer }} />)
    const body = json(html)
    expect(body).not.toMatch(/<\/script/i)
    expect(JSON.parse(body).text).toBe(answer)
  })

  it('a list of nodes is one @graph; nothing to state draws nothing', () => {
    const html = renderToStaticMarkup(<StructuredData data={[{ '@type': 'Thing', name: 'A' }, { '@type': 'Thing', name: 'B' }]} />)
    expect(JSON.parse(json(html))['@graph']).toHaveLength(2)
    expect(renderToStaticMarkup(<StructuredData data={{ name: '' }} />)).toBe('')
    expect(renderToStaticMarkup(<StructuredData data={null} />)).toBe('')
  })
})

describe('useStructuredDataIds', () => {
  const site = (config) =>
    new Website({ content: { config: { name: 'S', defaultLanguage: 'en', ...config }, theme: {}, pages: [{ route: '/', isIndex: true, title: 'Home', sections: [] }, { route: '/faq', title: 'FAQ', sections: [] }] } })

  it('the ids framework gives the site\'s, the publisher\'s and the page\'s nodes', () => {
    const website = site({ url: 'https://s.example/' })
    const page = website.pages.find((p) => p.route === '/faq')
    expect(useStructuredDataIds({ website, page })).toEqual({
      site: 'https://s.example/#website',
      publisher: 'https://s.example/#publisher',
      page: `${website.getPageUrl(page)}#webpage`,
    })
  })

  it('none where the site\'s address is unknown, as framework then writes none', () => {
    const website = site()
    expect(useStructuredDataIds({ website, page: website.pages[1] })).toEqual({ site: null, publisher: null, page: null })
  })
})

describe('recordStructuredData — a standard record in one call', () => {
  const ADDRESS = 'https://calderbay.example/'
  const site = (config) =>
    new Website({ content: { config: { name: 'S', defaultLanguage: 'en', ...config }, theme: {}, pages: [{ route: '/', isIndex: true, title: 'Home', sections: [] }, { route: '/events/gala', title: 'Gala', sections: [] }] } })

  it("the type's mapping, with the page's @ids and the site's address", () => {
    const website = site({ url: ADDRESS })
    const block = { website, page: website.pages[1] }
    const node = recordStructuredData(block, '@std/event', { title: 'Gala', startDate: '2026-06-01', image: '/gala.jpg' }, { main: true })
    expect(node).toEqual({
      '@type': 'Event',
      '@id': `${ADDRESS}events/gala#event`,
      name: 'Gala',
      startDate: '2026-06-01',
      image: `${ADDRESS}gala.jpg`,
      url: `${ADDRESS}events/gala`,
      mainEntityOfPage: { '@id': `${ADDRESS}events/gala#webpage` },
    })
    const html = renderToStaticMarkup(<StructuredData data={node} />)
    expect(JSON.parse(json(html))['@context']).toBe('https://schema.org')
  })

  it('a record of a list states no page of its own; a testimonial reviews the publisher', () => {
    const website = site({ url: ADDRESS })
    const node = recordStructuredData({ website, page: website.pages[0] }, '@std/testimonial', { quote: 'Kind.', name: 'Sam' })
    expect(node).toEqual({ '@type': 'Review', reviewBody: 'Kind.', author: { '@type': 'Person', name: 'Sam' }, itemReviewed: { '@id': `${ADDRESS}#publisher` } })
  })

  it("null for a type with no mapping; where the site's address is unknown, no @id and no address", () => {
    const website = site()
    const block = { website, page: website.pages[1] }
    expect(recordStructuredData(block, '@std/form', { name: 'x' })).toBeNull()
    expect(recordStructuredData(block, '@std/event', { title: 'Gala', image: '/gala.jpg' }, { main: true })).toEqual({ '@type': 'Event', name: 'Gala' })
  })
})
