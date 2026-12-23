/**
 * A component whose code is fetched the first time it is drawn (`onDemand`): what shows until its file
 * is here and where it doesn't arrive, asking for it again, and what a server draws.
 *
 * @vitest-environment jsdom
 */

import React, { lazy, StrictMode, Suspense, use, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onDemand } from '../src/index.js'

const Board = ({ year, onClose }) => (
  <section>
    <h2>Board {year}</h2>
    {onClose && <button onClick={onClose}>close</button>}
  </section>
)
const Waiting = ({ year }) => <p>waiting for {year}</p>
const DidntArrive = ({ year, retry }) => (
  <p>
    no board for {year}{' '}
    <button type="button" onClick={retry}>
      again
    </button>
  </p>
)

/** A file the test sends, or fails, when it says so: one answer for each time it is asked for. */
function file() {
  const asked = []
  const load = vi.fn(() => new Promise((resolve, reject) => asked.push({ resolve, reject })))
  return {
    load,
    arrives: (Component = Board) => act(async () => asked.at(-1).resolve({ default: Component })),
    fails: (message = 'Failed to fetch dynamically imported module') => act(async () => asked.at(-1).reject(new TypeError(message))),
  }
}

const shown = () => document.body.textContent
const press = (name) => act(async () => fireEvent.click(screen.getByRole('button', { name })))

let said
beforeEach(() => {
  said = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('a component whose file is on its way', () => {
  it('⭐ is asked for when it is drawn, and never before', async () => {
    const { load, arrives } = file()
    const Piece = onDemand(load, { waiting: Waiting })
    expect(load).not.toHaveBeenCalled()
    render(<Piece year={2026} />)
    expect(load).toHaveBeenCalledTimes(1)
    expect(shown()).toBe('waiting for 2026')
    await arrives()
    expect(shown()).toBe('Board 2026')
    expect(said).not.toHaveBeenCalled()
  })

  it('is one file however many are drawn, and there at once for a later one', async () => {
    const { load, arrives } = file()
    const Piece = onDemand(load, { waiting: Waiting })
    const { rerender } = render([<Piece key="a" year={1} />, <Piece key="b" year={2} />])
    expect(shown()).toBe('waiting for 1waiting for 2')
    await arrives()
    expect(shown()).toBe('Board 1Board 2')
    rerender(<Piece key="c" year={3} />)
    expect(shown()).toBe('Board 3')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('takes new props while it waits and after, and a ref', async () => {
    const { load, arrives } = file()
    const Piece = onDemand(load, { waiting: Waiting })
    const ref = { current: null }
    const { rerender } = render(<Piece year={1} />)
    rerender(<Piece year={2} ref={ref} />)
    expect(shown()).toBe('waiting for 2')
    await arrives(({ year, ref: given }) => <b ref={given}>year {year}</b>)
    rerender(<Piece year={3} ref={ref} />)
    expect(shown()).toBe('year 3')
    expect(ref.current.tagName).toBe('B')
  })

  it('draws nothing for it where no `waiting` is given', async () => {
    const { load, arrives } = file()
    const Piece = onDemand(load)
    render(<Piece year={1} />)
    expect(shown()).toBe('')
    await arrives()
    expect(shown()).toBe('Board 1')
  })

  it('⭐ shows `waiting` for what the component itself waits for too, and never holds the page back', async () => {
    const { load, arrives } = file()
    const Piece = onDemand(load, { waiting: Waiting })
    let answer
    const asked = new Promise((resolve) => (answer = resolve))
    const Page = () => {
      const [open, setOpen] = useState(false)
      return (
        <main>
          <button onClick={() => setOpen(true)}>{open ? 'opened ' : 'open'}</button>
          {open && <Piece year={1} />}
        </main>
      )
    }
    // Its file is here already, so nothing but the component's own answer is waited for.
    render(<Piece year={0} />)
    await arrives(() => <b>{use(asked)}</b>)
    cleanup()
    render(<Page />)
    await press('open')
    expect(shown()).toBe('opened waiting for 1')
    await act(async () => answer('an answer'))
    expect(shown()).toBe('opened an answer')
  })

  it('works in strict mode, asked for once', async () => {
    const { load, arrives } = file()
    const Piece = onDemand(load, { waiting: Waiting })
    render(<Piece year={1} />, { wrapper: StrictMode })
    await arrives()
    expect(shown()).toBe('Board 1')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('a file with no default export is an error, which says what is wrong', async () => {
    const { load, arrives } = file()
    const Piece = onDemand(load, { waiting: Waiting })
    let caught
    class Boundary extends React.Component {
      state = {}
      static getDerivedStateFromError = () => ({ failed: true })
      componentDidCatch = (error) => (caught = error)
      render = () => (this.state.failed ? 'an error' : this.props.children)
    }
    render(<Piece year={1} />, { wrapper: Boundary })
    await arrives(null)
    expect(shown()).toBe('an error')
    expect(caught.message).toMatch(/Element type is invalid.*OnDemand/s)
  })
})

describe('as soon as its file is here', () => {
  /** How long after it is drawn the board shows, drawn as a browser draws, with a file that takes no time. */
  async function timeToShow(Piece) {
    const testing = globalThis.IS_REACT_ACT_ENVIRONMENT
    globalThis.IS_REACT_ACT_ENVIRONMENT = false
    const place = document.body.appendChild(document.createElement('div'))
    const root = createRoot(place)
    const from = performance.now()
    root.render(<Piece year={1} />)
    while (place.textContent !== 'Board 1') await new Promise((resolve) => setTimeout(resolve, 2))
    const took = performance.now() - from
    root.unmount()
    place.remove()
    globalThis.IS_REACT_ACT_ENVIRONMENT = testing
    return took
  }
  const load = async () => ({ default: Board })

  it('⭐ shows, with no wait added', async () => {
    expect(await timeToShow(onDemand(load, { waiting: Waiting }))).toBeLessThan(150)
  })

  it('CONTROL — with React’s `lazy`, not before its fallback has shown for 300 ms', async () => {
    const Lazy = lazy(load)
    const took = await timeToShow((props) => (
      <Suspense fallback={<Waiting {...props} />}>
        <Lazy {...props} />
      </Suspense>
    ))
    expect(took).toBeGreaterThan(280)
  })
})

describe('a file that doesn’t arrive', () => {
  it('⭐ is `failed` in its place, and `retry` fetches it again with the page as it was', async () => {
    const { load, arrives, fails } = file()
    const Piece = onDemand(load, { waiting: Waiting, failed: DidntArrive })
    render(
      <form>
        <input aria-label="note" />
        <Piece year={2026} />
      </form>,
    )
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'half a sentence' } })
    await fails()
    expect(shown()).toBe('no board for 2026 again')
    expect(said).toHaveBeenCalledWith(expect.stringContaining('[onDemand]'), expect.objectContaining({ message: 'Failed to fetch dynamically imported module' }))

    await press('again')
    expect(shown()).toBe('waiting for 2026')
    expect(load).toHaveBeenCalledTimes(2)
    await fails()
    expect(shown()).toBe('no board for 2026 again')

    await press('again')
    await arrives()
    expect(shown()).toBe('Board 2026')
    expect(screen.getByRole('textbox').value).toBe('half a sentence')
  })

  it('⭐ comes back everywhere it was missing, from one `retry`', async () => {
    const { load, arrives, fails } = file()
    const Piece = onDemand(load, { waiting: Waiting, failed: DidntArrive })
    render([<Piece key="a" year={1} />, <Piece key="b" year={2} />])
    await fails()
    expect(shown()).toBe('no board for 1 againno board for 2 again')
    await act(async () => fireEvent.click(screen.getAllByRole('button')[0]))
    expect(shown()).toBe('waiting for 1waiting for 2')
    await arrives()
    expect(shown()).toBe('Board 1Board 2')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('`retry` pressed twice asks once', async () => {
    const { load, fails } = file()
    let again
    const Piece = onDemand(load, { failed: ({ retry }) => ((again = retry), 'failed') })
    render(<Piece />)
    await fails()
    await act(async () => {
      again()
      again()
    })
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('⭐ is asked for again by the next one drawn once it has left the page, which never shows the failure', async () => {
    const { load, arrives, fails } = file()
    const seen = []
    const Piece = onDemand(load, { waiting: () => (seen.push('waiting'), 'waiting'), failed: () => (seen.push('failed'), 'failed') })
    const { rerender } = render(<Piece />)
    await fails()
    expect(seen.at(-1)).toBe('failed')
    rerender(null)
    seen.length = 0
    rerender(<Piece year={2} />)
    expect([...new Set(seen)]).toEqual(['waiting'])
    await arrives()
    expect(shown()).toBe('Board 2')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('and by the next one where it failed after the last had left', async () => {
    const { load, arrives, fails } = file()
    const Piece = onDemand(load, { waiting: Waiting, failed: DidntArrive })
    const { rerender } = render(<Piece year={1} />)
    rerender(null)
    await fails()
    rerender(<Piece year={2} />)
    expect(shown()).toBe('waiting for 2')
    expect(load).toHaveBeenCalledTimes(2)
    await arrives()
    expect(shown()).toBe('Board 2')
  })

  it('one drawn beside others that failed shows it too, and asks nothing', async () => {
    const { load, fails } = file()
    const Piece = onDemand(load, { waiting: Waiting, failed: DidntArrive })
    const { rerender } = render([<Piece key="a" year={1} />])
    await fails()
    rerender([<Piece key="a" year={1} />, <Piece key="b" year={2} />])
    expect(shown()).toBe('no board for 1 againno board for 2 again')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('⭐ a window closes while its editor is on its way, and when it doesn’t arrive', async () => {
    for (const settle of [null, 'fails']) {
      const { load, ...editor } = file()
      const Frame = ({ onClose, children }) => (
        <div role="dialog">
          {children} <button onClick={onClose}>close</button>
        </div>
      )
      const Editor = onDemand(load, { waiting: Frame, failed: (props) => <Frame {...props}>no editor</Frame> })
      const Page = () => {
        const [open, setOpen] = useState(true)
        return open ? <Editor onClose={() => setOpen(false)} /> : 'closed'
      }
      render(<Page />)
      if (settle) await editor[settle]()
      await press('close')
      expect(shown()).toBe('closed')
      cleanup()
    }
  })

  it('leaves its place empty where no `failed` is given, and the console says why', async () => {
    const { load, fails } = file()
    const Piece = onDemand(load, { waiting: Waiting })
    render(<Piece year={1} />)
    await fails('a mistake in the file')
    expect(shown()).toBe('')
    expect(said).toHaveBeenCalledTimes(1)
    expect(said.mock.calls[0][1].message).toBe('a mistake in the file')
  })
})

describe('on a server', () => {
  it('⭐ is `waiting` on every page, and the file is never asked for', async () => {
    const load = vi.fn(async () => ({ default: Board }))
    const Piece = onDemand(load, { waiting: Waiting, failed: DidntArrive })
    for (let page = 1; page <= 3; page++) {
      expect(renderToString(<Piece year={page} />).replaceAll('<!-- -->', '')).toBe(`<p>waiting for ${page}</p>`)
      await new Promise((resolve) => setTimeout(resolve))
    }
    expect(load).not.toHaveBeenCalled()
    expect(said).not.toHaveBeenCalled()
  })
})
