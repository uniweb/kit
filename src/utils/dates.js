/**
 * Dates as a page writes them: in its language, and the day they name wherever they are read.
 *
 * A record's date is text, at the precision its field declares: a day (`2026-05-28`), a month
 * (`2026-05`) or a year (`2026`). JavaScript reads each as an instant, midnight in UTC, so written
 * in the reader's time zone it is the day before anywhere west of Greenwich: `2017` reads "December
 * 31, 2016" in Toronto. Here it is the day, the month or the year it says, and nothing finer.
 *
 * A date and time is written on the clock in `timeZone`. With none, it reads as it was written: 4:00 PM
 * for `2026-05-28T16:00:00-04:00`, an event's start with its place's offset, whoever reads it and
 * wherever the page was made. What says when and nothing of where, UTC's own (`2026-05-28T20:00:00Z`),
 * a `Date` or its milliseconds, is written on the reader's clock.
 */
import { getUniweb } from '@uniweb/core'

const DATE = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/
const DATE_TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?$/i

/** What each precision can write, of the parts `Intl.DateTimeFormat` names. */
const PARTS = {
  year: ['era', 'year'],
  month: ['era', 'year', 'month'],
  day: ['era', 'year', 'month', 'day', 'weekday'],
}
const TIME_PARTS = ['hour', 'minute', 'second', 'fractionalSecondDigits', 'dayPeriod', 'timeZoneName']
const ALL_PARTS = [...PARTS.day, ...TIME_PARTS]

/** A month as each `dateStyle` writes it, since the style itself writes a day. */
const MONTH_IN = { full: 'long', long: 'long', medium: 'short', short: 'numeric' }

/** The options that are `formatDate`'s rather than an element's, for a component that takes both. */
export const DATE_OPTIONS = new Set([
  ...ALL_PARTS,
  ...['dateStyle', 'timeStyle', 'timeZone', 'hour12', 'hourCycle', 'calendar', 'numberingSystem', 'until', 'locale'],
])

/**
 * What a value is: `holds`, how precise it is (`year`, `month`, `day` or `time`); `at`, its instant,
 * where it says one; and `digits`, what it says itself of the day and the hour, as an instant to read in
 * UTC. `null` for what is no date.
 */
function readDate(value) {
  if (value instanceof Date || (typeof value === 'number' && !isYear(value))) {
    const at = new Date(value)
    return Number.isNaN(at.getTime()) ? null : { holds: 'time', at }
  }
  const text = String(value ?? '').trim()
  const date = DATE.exec(text)
  if (date) {
    const [, year, month, day] = date
    const digits = new Date(0)
    digits.setUTCFullYear(Number(year), month ? Number(month) - 1 : 0, day ? Number(day) : 1)
    // `2026-02-30` is no day, and JavaScript would make it March's.
    if ((month && digits.getUTCMonth() !== Number(month) - 1) || (day && digits.getUTCDate() !== Number(day))) return null
    return { holds: day ? 'day' : month ? 'month' : 'year', digits }
  }
  const timed = DATE_TIME.exec(text)
  if (!timed) return null
  const [, day, time, zone] = timed
  const digits = new Date(`${day}T${time}Z`)
  if (Number.isNaN(digits.getTime())) return null
  if (!zone) return { holds: 'time', digits }
  if (zone.toUpperCase() === 'Z') return { holds: 'time', at: digits }
  return { holds: 'time', at: new Date(`${day}T${time}${zone.replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')}`), digits }
}

/** A year a file wrote as a number: `year: 2017`. As milliseconds it would be the first seconds of 1970. */
const isYear = (value) => Number.isInteger(value) && value >= 1000 && value <= 9999

const zones = new Map()

/**
 * A time zone `Intl` knows, or `undefined`. A record holds one as text, so it can hold what is none, and
 * that must not cost the reader the page: the date is written as with no zone, and the console says why.
 */
function knownZone(timeZone) {
  if (!timeZone) return undefined
  if (!zones.has(timeZone)) {
    let known = timeZone
    try {
      new Intl.DateTimeFormat('en', { timeZone })
    } catch {
      known = undefined
      console.warn(`[formatDate] "${timeZone}" is not a time zone, so the date is written without one. Name it as in "America/Toronto".`)
    }
    zones.set(timeZone, known)
  }
  return zones.get(timeZone)
}

/**
 * Where a date is read: the instant to write, and the clock to write it on, the reader's where that is
 * `undefined`. `own` is a date read as it was written, whose zone has no name to give.
 */
function onClock({ at, digits }, asked) {
  const timeZone = at && knownZone(asked)
  if (timeZone || !digits) return { at, timeZone, own: false }
  return { at: digits, timeZone: 'UTC', own: true }
}

/** The options that write a date, of those asked for: the parts it holds, or `null` where it holds none. */
function partsOf(holds, asked, { timeZone, own }) {
  const { dateStyle, timeStyle, timeZoneName, ...rest } = asked
  const given = dateStyle || timeStyle || ALL_PARTS.some((part) => asked[part] !== undefined)
  const style = given ? dateStyle : 'long'
  if (holds === 'time') return { ...rest, dateStyle: style, timeStyle, timeZone, timeZoneName: own ? undefined : timeZoneName }
  const held = Object.fromEntries(Object.entries(rest).filter(([key]) => !ALL_PARTS.includes(key) || PARTS[holds].includes(key)))
  const day = { ...held, timeZone }
  if (style) {
    if (holds === 'day') return { ...day, dateStyle: style }
    return { ...day, year: 'numeric', ...(holds === 'month' && { month: MONTH_IN[style] }) }
  }
  return PARTS[holds].some((part) => held[part] !== undefined) ? day : null
}

const formatters = new Map()

/**
 * A formatter for a language and options, made once: making one costs far more than using it. One with
 * no `timeZone` keeps the zone it was made in, so it is kept by where the reader's clock is now.
 */
function formatterFor(locale, options) {
  const clock = options.timeZone ? '' : new Date().getTimezoneOffset()
  const key = `${locale} ${clock} ${JSON.stringify(options)}`
  if (!formatters.has(key)) formatters.set(key, new Intl.DateTimeFormat(locale, options))
  return formatters.get(key)
}

/** A language as `Intl` takes it, `undefined` for what names none: a site may name one its own way. */
function languageTag(locale) {
  try {
    return Intl.getCanonicalLocales(String(locale ?? '').replaceAll('_', '-'))[0]
  } catch {
    return undefined
  }
}

/**
 * A date in the page's language: "May 28, 2026", "28 mai 2026".
 *
 * ```js
 * formatDate('2026-05-28')                                       // May 28, 2026
 * formatDate('2026-05')                                          // May 2026
 * formatDate(event.starts, { dateStyle: 'full', timeStyle: 'short', timeZone: event.timezone })
 * formatDate('2026-05-28', { month: 'short', day: 'numeric' })   // May 28
 * formatDate('2026-05-03', { until: '2026-05-05' })              // May 3 – 5, 2026
 * ```
 *
 * The options are `Intl.DateTimeFormat`'s, `{ dateStyle: 'long' }` with none, and a part the date
 * doesn't hold is left out: `2026-05` has no day to write, and a day has no time. `until` writes a
 * run of dates as the language does, saying once what the two share.
 *
 * `timeZone` is the clock to write a date and time on. A record that names none, or names it wrong, has
 * its date written as it was, or on the reader's clock where it is in UTC.
 *
 * @param {string|number|Date|null} value - a day, a month or a year as a record holds one, or a moment
 * @param {Intl.DateTimeFormatOptions & { until?: string|number|Date|null, locale?: string }} [options] -
 *   `locale` writes it in another language than the page's, such as `en-GB` on a page in `en`
 * @returns {string} empty for no date, and what is no date at all as it was written
 */
export function formatDate(value, { until, locale, timeZone, ...asked } = {}) {
  const language = languageTag(locale ?? getUniweb()?.activeWebsite?.getActiveLocale?.())
  const [from, to] = [value, until].map((each) => {
    if (each == null || each === '') return null
    const date = readDate(each)
    if (!date) return { text: String(each) }
    const clock = onClock(date, timeZone)
    const parts = partsOf(date.holds, asked, clock)
    return { at: clock.at, formatter: parts && formatterFor(language, parts) }
  })
  if (from?.formatter && from.formatter === to?.formatter && from.at <= to.at) return from.formatter.formatRange(from.at, to.at)
  const written = [from, to].map((each) => (each ? (each.text ?? each.formatter?.format(each.at) ?? '') : '')).filter(Boolean)
  return written[0] === written[1] ? (written[0] ?? '') : written.join(' – ')
}

/**
 * The day a moment falls on, as a date field holds it: `dayOf()` is today, `2026-05-28`, on the
 * reader's calendar. `new Date().toISOString()` says UTC's day, which in Toronto is already tomorrow at
 * eight in the evening. The clock is the one `formatDate` writes the moment on, so
 * `dayOf(new Date(), { timeZone })` is today somewhere else.
 *
 * Days written so compare as text: `event.starts >= dayOf()`. A month or a year names no single day,
 * so it is `null`; compare it at the precision it has, `role.until >= dayOf().slice(0, role.until.length)`.
 *
 * @param {string|number|Date|null} [moment] - now, when it is called with nothing at all. A field that
 *   holds no date is `null`, never today
 * @param {{ timeZone?: string }} [options] - the clock to read it on, such as an event's
 * @returns {string|null}
 */
export function dayOf(...given) {
  const [moment, { timeZone } = {}] = given.length ? given : [new Date()]
  const date = readDate(moment)
  if (!date || date.holds === 'year' || date.holds === 'month') return null
  const clock = onClock(date, timeZone)
  const options = { year: 'numeric', month: '2-digit', day: '2-digit', calendar: 'gregory', numberingSystem: 'latn', timeZone: clock.timeZone }
  const parts = Object.fromEntries(formatterFor('en', options).formatToParts(clock.at).map(({ type, value }) => [type, value]))
  return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`
}

/**
 * A date as `<time dateTime>` takes it, or `undefined` for what is no date.
 *
 * @param {string|number|Date|null} value
 * @returns {string|undefined}
 */
export function machineDate(value) {
  const date = value == null || value === '' ? null : readDate(value)
  if (!date) return undefined
  const iso = (date.at ?? date.digits).toISOString()
  if (date.holds === 'time') return date.at ? iso : iso.slice(0, 19)
  return iso.slice(0, { year: 4, month: 7, day: 10 }[date.holds])
}
