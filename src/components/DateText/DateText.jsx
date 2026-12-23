/**
 * DateText Component
 *
 * A date in the page's language, as a `<time>` that machines read too.
 */
import React from 'react'
import { DATE_OPTIONS, formatDate, machineDate } from '../../utils/dates.js'

/**
 * A date, a month, a year or a moment, written as `formatDate` writes it. It takes `formatDate`'s
 * options as props, and passes every other prop to the element it draws.
 *
 * ```jsx
 * <DateText value={article.date} className="text-subtle" />
 * <DateText value={role.start} until={role.end} month="short" year="numeric" />
 * <DateText value={event.starts} timeZone={event.timezone} dateStyle="full" timeStyle="short" />
 * ```
 *
 * It draws nothing for no date, and what is no date at all as it was written. A run of dates is a
 * `<span>`, since a `<time>` names one.
 *
 * @param {object} props
 * @param {string|number|Date|null} props.value
 * @param {string|number|Date|null} [props.until] - where a run of dates ends
 */
export function DateText({ value, ...props }) {
  const options = {}
  const rest = {}
  for (const [name, given] of Object.entries(props)) (DATE_OPTIONS.has(name) ? options : rest)[name] = given
  const text = formatDate(value, options)
  if (!text) return null
  const dateTime = options.until == null || options.until === '' ? machineDate(value) : undefined
  return dateTime ? (
    <time dateTime={dateTime} {...rest}>
      {text}
    </time>
  ) : (
    <span {...rest}>{text}</span>
  )
}

export default DateText
