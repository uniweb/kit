// @vitest-environment jsdom
/**
 * Dates, wherever they are read: `formatDate`, `dayOf` and `DateText`.
 *
 * The defect they are for is a time zone's. JavaScript reads `2026-05-28` as midnight in UTC, so a page
 * that writes it in the reader's own zone says May 27 anywhere west of Greenwich, and a page tested in
 * Europe never shows it. So every plain date here is read in three zones.
 */
import React from 'react'
import { render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DateText, dayOf, formatDate } from '../src/index.js'

const zoneBefore = process.env.TZ
const readIn = (zone) => {
  process.env.TZ = zone
}
const inLanguage = (locale) => {
  globalThis.uniweb = { activeWebsite: { getActiveLocale: () => locale } }
}

beforeEach(() => {
  readIn('America/Toronto')
  inLanguage('en')
})
afterEach(() => {
  if (zoneBefore === undefined) delete process.env.TZ
  else process.env.TZ = zoneBefore
  delete globalThis.uniweb
  vi.restoreAllMocks()
})

// A space Intl sets thin or narrow is a space to whoever reads the page.
const plain = (text) => text.replace(/[\u2009\u202f\u00a0]/g, ' ')
const written = (...args) => plain(formatDate(...args))

describe.each(['America/Toronto', 'UTC', 'Asia/Tokyo'])('a date read in %s', (zone) => {
  beforeEach(() => readIn(zone))

  it('CONTROL — is in that zone: JavaScript alone names another day west of Greenwich', () => {
    const alone = new Date('2026-05-28').toLocaleDateString('en', { dateStyle: 'long' })
    expect(alone).toBe(zone === 'America/Toronto' ? 'May 27, 2026' : 'May 28, 2026')
  })

  it('is the day, the month or the year it names', () => {
    expect(written('2026-05-28')).toBe('May 28, 2026')
    expect(written('2026-05')).toBe('May 2026')
    expect(written('2017')).toBe('2017')
    expect(written(2017)).toBe('2017')
  })

  it('writes a run of them, saying once what they share', () => {
    expect(written('2026-05-03', { until: '2026-05-05' })).toBe('May 3 – 5, 2026')
    expect(written('2026-05', { until: '2026-09' })).toBe('May – September 2026')
    expect(written('2024', { until: '2026' })).toBe('2024 – 2026')
  })

  // A host makes a page in UTC, so an event at its place's hour must not become another in its HTML.
  it('and a date and time is as it was written, with no zone or with its place’s offset', () => {
    for (const starts of ['2026-05-28T23:30', '2026-05-28T23:30:00-04:00', '2026-05-28T23:30:00+0530']) {
      expect(written(starts, { dateStyle: 'medium', timeStyle: 'short' })).toBe('May 28, 2026, 11:30 PM')
      expect(dayOf(starts)).toBe('2026-05-28')
    }
    expect(written('2026-05-28T09:00:00-04:00', { until: '2026-05-28T17:00:00-04:00', hour: 'numeric' })).toBe('9 AM – 5 PM')
  })

  it('or on the clock it is given, wherever it is read', () => {
    const both = { dateStyle: 'medium', timeStyle: 'short' }
    expect(written('2026-05-28T23:30:00-04:00', { ...both, timeZone: 'Europe/Paris' })).toBe('May 29, 2026, 5:30 AM')
    expect(dayOf('2026-05-28T23:30:00-04:00', { timeZone: 'Europe/Paris' })).toBe('2026-05-29')
    expect(written('2026-05-28T20:00:00Z', { hour: 'numeric', timeZoneName: 'short', timeZone: 'America/Toronto' })).toBe('4 PM EDT')
  })
})

describe('formatDate', () => {
  it("writes in the page's language, or the one asked for", () => {
    inLanguage('fr')
    expect(written('2026-05-28')).toBe('28 mai 2026')
    expect(written('2026-05-28', { locale: 'en-GB' })).toBe('28 May 2026')
    inLanguage('pt_BR')
    expect(written('2026-05-28')).toBe('28 de maio de 2026')
  })

  it('leaves out a part the date does not hold', () => {
    expect(written('2026-05-28', { month: 'short', day: 'numeric' })).toBe('May 28')
    expect(written('2026-05', { month: 'short', day: 'numeric' })).toBe('May')
    expect(written('2017', { month: 'short' })).toBe('')
    expect(written('2017', { dateStyle: 'medium' })).toBe('2017')
    expect(written('2026-05', { dateStyle: 'medium' })).toBe('May 2026')
    expect(written('2026-05-28', { dateStyle: 'medium', timeStyle: 'short' })).toBe('May 28, 2026')
  })

  it("writes a moment on the reader's clock, or the clock it is given", () => {
    const moment = '2026-12-23T03:30:00.123456Z'
    const both = { dateStyle: 'medium', timeStyle: 'short' }
    expect(written(moment)).toBe('December 22, 2026')
    expect(written(moment, both)).toBe('Dec 22, 2026, 10:30 PM')
    expect(written(moment, { ...both, timeZone: 'Asia/Tokyo' })).toBe('Dec 23, 2026, 12:30 PM')
    expect(written(new Date(moment))).toBe('December 22, 2026')
    expect(written(Date.parse(moment))).toBe('December 22, 2026')
    expect(written('2026-12-23T03:30:00+0530', { ...both, timeZone: 'Asia/Kolkata' })).toBe('Dec 23, 2026, 3:30 AM')
  })

  it('is written as with no zone where a record names what is none, and the console says so once', () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const both = { dateStyle: 'medium', timeStyle: 'short' }
    for (const timeZone of ['Eastern', 'Eastern', '', null, undefined]) {
      expect(written('2026-05-28T16:00:00-04:00', { ...both, timeZone })).toBe('May 28, 2026, 4:00 PM')
      expect(written('2026-12-23T03:30:00Z', { ...both, timeZone })).toBe('Dec 22, 2026, 10:30 PM')
      expect(dayOf('2026-12-23T03:30:00Z', { timeZone })).toBe('2026-12-22')
    }
    expect(warned.mock.calls.map(([said]) => said)).toEqual([expect.stringContaining('"Eastern" is not a time zone')])
  })

  it('writes a run between two precisions, or one that ends before it starts, as its two dates', () => {
    expect(written('2026-05', { until: '2026-09-04' })).toBe('May 2026 – September 4, 2026')
    expect(written('2026-05-05', { until: '2026-05-03' })).toBe('May 5, 2026 – May 3, 2026')
  })

  it('writes one date where a run has one, or begins and ends on the same', () => {
    expect(written('2026-05-03', { until: '2026-05-03' })).toBe('May 3, 2026')
    expect(written('2026-05-03', { until: '' })).toBe('May 3, 2026')
    expect(written('2026-05-03', { until: null })).toBe('May 3, 2026')
    expect(written(null, { until: '2026' })).toBe('2026')
  })

  it('is empty for no date, and shows what is no date as it was written', () => {
    for (const none of [null, undefined, '']) expect(formatDate(none)).toBe('')
    expect(formatDate('March 2021')).toBe('March 2021')
    expect(formatDate('2026-02-30')).toBe('2026-02-30')
    expect(formatDate('2026-13')).toBe('2026-13')
  })
})

describe('dayOf', () => {
  it('is the day a moment falls on where it is read, as a date field holds it', () => {
    expect(dayOf('2026-12-24T02:00:00Z')).toBe('2026-12-23')
    expect(dayOf(new Date('2026-12-24T02:00:00Z'))).toBe('2026-12-23')
    readIn('Asia/Tokyo')
    expect(dayOf('2026-12-24T02:00:00Z')).toBe('2026-12-24')
  })

  it("or on the clock it is given, such as an event's", () => {
    expect(dayOf('2026-12-24T02:00:00Z', { timeZone: 'UTC' })).toBe('2026-12-24')
  })

  it('is today with no moment', () => {
    const now = new Date()
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
    expect(dayOf()).toBe(today)
  })

  it('is a plain date itself, in full, in any language', () => {
    inLanguage('ar-EG')
    expect(dayOf('2026-5-3')).toBe('2026-05-03')
    expect(dayOf('2026-05-28T23:30')).toBe('2026-05-28')
  })

  it('is null for a month or a year, which name no one day, and for no date', () => {
    for (const none of ['2026-12', '2026', 2026, 'soon', '', null]) expect(dayOf(none)).toBe(null)
  })

  // A membership with no end must not read as one that ends today.
  it('is null for a field a record lacks, never today', () => {
    const lifetime = {}
    expect(dayOf(lifetime.ends_at)).toBe(null)
    expect(dayOf(lifetime.ends_at, { timeZone: 'UTC' })).toBe(null)
  })
})

describe('DateText', () => {
  const drawn = (props) => render(<DateText {...props} />).container.innerHTML

  it('is a <time> that machines read, at the precision the date has', () => {
    expect(drawn({ value: '2026-05-28' })).toBe('<time datetime="2026-05-28">May 28, 2026</time>')
    expect(drawn({ value: '2026-05' })).toBe('<time datetime="2026-05">May 2026</time>')
    expect(drawn({ value: 2017 })).toBe('<time datetime="2017">2017</time>')
    // HTML takes a moment to the millisecond, and the engine gives six digits.
    expect(drawn({ value: '2026-12-23T03:30:00.123456Z' })).toBe('<time datetime="2026-12-23T03:30:00.123Z">December 22, 2026</time>')
    expect(drawn({ value: '2026-05-28T23:30:00-04:00' })).toBe('<time datetime="2026-05-29T03:30:00.000Z">May 28, 2026</time>')
  })

  it("takes formatDate's options as props, and hands every other to the element", () => {
    expect(drawn({ value: '2026-05-28', month: 'short', day: 'numeric', className: 'text-subtle', title: 'x' })).toBe(
      '<time datetime="2026-05-28" class="text-subtle" title="x">May 28</time>',
    )
  })

  it('is a <span> for a run of dates, and for what is no date', () => {
    expect(plain(drawn({ value: '2026-05-03', until: '2026-05-05' }))).toBe('<span>May 3 – 5, 2026</span>')
    expect(drawn({ value: 'Spring 2026', className: 'when' })).toBe('<span class="when">Spring 2026</span>')
  })

  it('draws nothing for no date', () => {
    expect(drawn({ value: null })).toBe('')
    expect(drawn({ value: '', until: '' })).toBe('')
  })
})
