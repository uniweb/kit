/**
 * onDemand — a component whose code is fetched the first time it is drawn.
 */

import React, { Suspense, useLayoutEffect, useState } from 'react'

// What a file is until it arrives: not here yet, or asked for and not coming.
const WAITING = {}
const FAILED = {}

/**
 * A component in a file of its own, which the browser fetches the first time one is drawn: the app
 * behind a sign-in, an editor, a map, and whatever else most visitors never open.
 *
 * ```jsx
 * const Board = onDemand(() => import('./board/Board.jsx'), { waiting: Waiting, failed: DidntArrive })
 *
 * <Board year={2026} />
 * ```
 *
 * `waiting` is drawn until the file is here, and `failed` when it doesn't arrive. Each is a component,
 * given the props the piece was drawn with, so a window can still be closed while its editor is on
 * its way. `failed` is given `retry` too, which fetches the file again where it stands, with the rest of
 * the page as it was. Without one or the other its place stays empty, and the console always says why
 * a file didn't arrive.
 *
 * The file is one, however many are drawn: it is fetched once, and a `retry` brings back every one
 * that was missing it. A failure is forgotten once none is on the page, so the next one drawn asks again.
 *
 * A server draws `waiting`, on every page, since only a browser fetches the file.
 *
 * React's `lazy` would show it later: React holds back what replaces a `<Suspense>` fallback until the
 * fallback has shown for 300 ms, however soon the file came. It also keeps a failure for the whole visit.
 *
 * @param {() => Promise<{ default: import('react').ComponentType<any> }>} load - `() => import('./Board.jsx')`,
 *   a file whose default export is the component
 * @param {object} [options]
 * @param {import('react').ComponentType<any>} [options.waiting] - drawn until the file is here
 * @param {import('react').ComponentType<any>} [options.failed] - drawn when it doesn't arrive, given `retry`
 * @returns {import('react').FunctionComponent<any>} the component, drawn like any other
 */
export function onDemand(load, { waiting: Waiting, failed: Failed } = {}) {
  let now = WAITING
  let asking = false
  const drawn = new Set()

  function become(next) {
    now = next
    for (const show of drawn) show(now)
  }

  async function ask() {
    if (asking) return
    asking = true
    let next
    try {
      next = { Piece: (await load()).default }
    } catch (error) {
      console.error('[onDemand] A component’s file didn’t load:', error)
      // With none on the page to say so, the next one drawn asks again.
      next = drawn.size ? FAILED : WAITING
    }
    asking = false
    become(next)
  }

  function retry() {
    if (now !== FAILED) return
    become(WAITING)
    ask()
  }

  function draw(show) {
    drawn.add(show)
    // What came since it was rendered.
    show(now)
    if (now === WAITING) ask()
    return () => {
      drawn.delete(show)
      if (!drawn.size && now === FAILED) now = WAITING
    }
  }

  return function OnDemand(props) {
    const [file, show] = useState(now)
    // As soon as it is on the page, before the browser paints. A server runs no effect.
    useLayoutEffect(() => draw(show), [])

    const waiting = Waiting ? <Waiting {...props} /> : null
    if (file === WAITING) return waiting
    if (file === FAILED) return Failed ? <Failed {...props} retry={retry} /> : null
    // A piece that waits for something of its own shows `waiting` too, and never blanks what is around it.
    return (
      <Suspense fallback={waiting}>
        <file.Piece {...props} />
      </Suspense>
    )
  }
}

export default onDemand
