/**
 * `useInView`: what it says of an element as it scrolls, and once it has gone from the page.
 *
 * The observer here reports when the test says so.
 *
 * @vitest-environment jsdom
 */

import React, { useEffect } from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useInView } from '../src/index.js'

/** The observers at work, each with the element it watches. */
let watching
const report = (isIntersecting) => act(() => watching.forEach(({ tell, node }) => tell([{ isIntersecting, target: node }])))

beforeEach(() => {
  watching = new Set()
  vi.stubGlobal('IntersectionObserver', class {
    constructor(tell) { this.tell = tell }
    observe(node) { this.node = node; watching.add(this) }
    disconnect() { watching.delete(this) }
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

let seen
function Box({ shown = true, options, name = 'end' }) {
  const { ref, inView } = useInView(options)
  seen = inView
  return shown ? <i key={name} ref={ref} /> : null
}

it('CONTROL: an element comes into view, and leaves it', () => {
  render(<Box />)
  expect(seen).toBe(false)
  report(true)
  expect(seen).toBe(true)
  report(false)
  expect(seen).toBe(false)
})

it('⭐ one that is gone from the page is not in view', () => {
  const { rerender } = render(<Box />)
  report(true)
  rerender(<Box shown={false} />)
  expect([seen, watching.size]).toEqual([false, 0])
  // And the one that takes its place is out of view until it is seen.
  rerender(<Box />)
  expect(seen).toBe(false)
  report(true)
  expect(seen).toBe(true)
})

it('one seen once stays so, with `triggerOnce`', () => {
  const { rerender } = render(<Box options={{ triggerOnce: true }} />)
  report(true)
  rerender(<Box options={{ triggerOnce: true }} shown={false} />)
  expect(seen).toBe(true)
})

it('⭐ a list goes on part by part as its end is reached, and asks for each part once', () => {
  const asked = []
  function List({ parts }) {
    const { ref, inView } = useInView()
    useEffect(() => { if (inView) asked.push(parts) }, [inView])
    return parts < 4 ? <i key={parts} ref={ref} /> : null
  }
  const { rerender } = render(<List parts={1} />)
  report(true)
  expect(asked).toEqual([1])
  // The part that came is short, so the end is still in view: the next is asked for.
  rerender(<List parts={2} />)
  report(true)
  expect(asked).toEqual([1, 2])
  // This one is long, so it isn't, until someone scrolls to it.
  rerender(<List parts={3} />)
  report(false)
  expect(asked).toEqual([1, 2])
  report(true)
  expect(asked).toEqual([1, 2, 3])
  // The last part has no end to reach.
  rerender(<List parts={4} />)
  expect([asked, watching.size]).toEqual([[1, 2, 3], 0])
})
