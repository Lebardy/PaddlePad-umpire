import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { crashed, downloaded, reset, server, serverRun, subscribe } from '../lib/demoServer.js'
import { EDGE, frameScale } from '../lib/demos.js'
import { useReducedMotion } from '../lib/hooks.js'
import Icon from './Icon.jsx'
import './DemoFrame.css'

// error: false, 'download' (its files did not arrive) or 'other'. tries: how often each person's frame was loaded anew.
const CLOSED = { run: -1, mode: null, people: [], who: 0, ready: {}, off: {}, error: false, tries: {} }

// One app to try. A picture and Try it first; the app and the server it
// shares with the other demos are fetched only then. It stays running when
// the tab changes; Reset ends every demo on the page and starts this one anew.
export default function DemoFrame({ tab, demo }) {
  const reduced = useReducedMotion()
  const run = useSyncExternalStore(subscribe, serverRun)
  const died = useSyncExternalStore(subscribe, crashed)
  const place = useRef(null)
  const dialog = useRef(null)
  const tryIt = useRef(null)
  const leaving = useRef(false)
  const latest = useRef(null)
  const stepped = useRef(false)
  const frames = useRef({})
  const [scale, setScale] = useState(null)
  const [kept, setKept] = useState(CLOSED)
  const [shown, setShown] = useState(false) // the full-screen panel
  const [toast, setToast] = useState(0)

  // What is kept belongs to one run of the server; a reset anywhere closes it.
  const state = kept.run === run ? kept : CLOSED
  const change = (next) => setKept((was) => (was.run === run ? { ...was, ...(typeof next === 'function' ? next(was) : next) } : was))
  const full = state.mode === 'full'
  const open = full ? shown : state.mode === 'page'
  const modal = full && shown
  const { who } = state
  const stopped = Boolean(state.mode) && died === run

  useEffect(() => {
    // A hidden tab has no room to measure.
    const measure = () => {
      if (!place.current?.clientWidth) return
      const next = frameScale({ width: demo.width, room: place.current.clientWidth, screen: window.innerWidth })
      setScale(next)
      // Too small for the page now (a tablet turned upright): full screen, in the same dialog, so the frames and what they hold stay.
      if (next === null) latest.current?.page()
    }
    const watch = new ResizeObserver(measure)
    watch.observe(place.current)
    return () => watch.disconnect()
  }, [demo])

  // What the apps say: one has drawn itself, or was asked for something left out.
  useEffect(() => {
    const hear = (event) => {
      if (event.origin !== location.origin) return
      const i = Object.keys(frames.current).find((k) => frames.current[k]?.contentWindow === event.source)
      if (i === undefined || event.data?.demo !== `${demo.app}:${i}`) return
      // Also after signing out inside it, which starts it again with its signal back.
      // A frame that draws late takes the error away.
      if (event.data.ready) change((was) => ({ ready: { ...was.ready, [i]: true }, off: { ...was.off, [i]: false }, error: Number(i) === was.who ? false : was.error }))
      if (event.data.notInDemo) setToast((n) => n + 1)
    }
    addEventListener('message', hear)
    return () => removeEventListener('message', hear)
  })

  // A frame that has drawn nothing in 30 s did not load: say so, and keep it, for it may still draw. It is counted for
  // the person shown only: back from another person to one still not drawn, the 30 s start again.
  const waiting = state.people.includes(who) && !state.ready[who] && !state.error && !stopped
  const tries = state.tries[who] ?? 0
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setKept((was) => (was.run === run ? { ...was, error: 'other' } : was)), 30_000)
    return () => clearTimeout(timer)
  }, [waiting, who, run, tries])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(0), 2500)
    return () => clearTimeout(timer)
  }, [toast])

  async function show(i, mode = state.mode) {
    const mine = serverRun()
    setKept((was) => ({ ...(was.run === mine ? was : CLOSED), run: mine, mode, who: i, error: false }))
    try {
      const running = await server()
      await running.signIn(demo.app, i)
      setKept((was) => (was.run === mine && !was.people.includes(i) ? { ...was, version: running.version, people: [...was.people, i] } : was))
    } catch (error) {
      if (mine === serverRun()) console.error(error)
      setKept((was) => (was.run === mine ? { ...was, error: error?.download ? 'download' : 'other' } : was))
    }
  }
  function press() {
    if (state.mode) return openFull()
    const mode = scale === null ? 'full' : 'page'
    if (mode === 'full') openFull()
    show(0, mode)
  }
  function openFull() {
    // The browser's Back closes a full-screen demo, so opening adds a step to go back over.
    if (stepped.current) return
    stepped.current = true
    leaving.current = false
    history.pushState({ demo: true }, '')
    setShown(true)
  }
  // Once: a second Escape before the first Back has come must not go back over the page too.
  function leave() {
    if (leaving.current) return
    leaving.current = true
    history.back()
  }
  // The frame of the person shown, loaded anew; the evening goes on.
  function again() {
    change((was) => ({ error: false, tries: { ...was.tries, [who]: (was.tries[who] ?? 0) + 1 } }))
  }
  function startOver(i = 0) {
    const mode = state.mode
    setToast(0)
    reset()
    show(i, mode)
  }
  function watchInstead() {
    if (full) leave()
    setTimeout(() => document.querySelector('.watch')?.scrollIntoView(), 100)
  }
  function flipSignal() {
    const off = !state.off[who]
    frames.current[who]?.contentWindow?.postMessage({ signal: !off }, location.origin)
    change((was) => ({ off: { ...was.off, [who]: off } }))
  }

  useEffect(() => {
    latest.current = { page: () => { if (state.mode === 'page') { change({ mode: 'full' }); openFull() } } }
  })

  // One dialog holds the frames in both modes, so turning full screen keeps them running.
  useEffect(() => {
    const box = dialog.current
    if (!box || !open) return
    if (!full) {
      box.show()
      return () => box.close()
    }
    box.showModal()
    const back = () => { leaving.current = false; stepped.current = false; setShown(false); requestAnimationFrame(() => tryIt.current?.focus()) }
    addEventListener('popstate', back)
    return () => { removeEventListener('popstate', back); if (box.open) box.close() }
  }, [open, full])

  const bar = (
    <div className={`demo-bar${state.mode === 'page' ? ' is-open' : ''}`}>
      {modal && <button type="button" onClick={leave}><Icon name="prev" size={20} /><span>Back</span></button>}
      <span className="sample-chip">Sample</span>
      <span className="demo-name">{demo.name}</span>
      {state.mode && demo.people.length > 1 && (
        <span className="demo-people" role="group" aria-label="Who you are">
          {demo.people.map((name, i) => <button type="button" key={name} data-short={name[0]} aria-pressed={who === i} onClick={() => show(i)}><Icon name="player" size={20} /><span>{name}</span></button>)}
        </span>
      )}
      {state.mode && demo.signal && (
        <button type="button" aria-pressed={Boolean(state.off[who])} onClick={flipSignal}><Icon name={state.off[who] ? 'offline' : 'signal'} size={20} /><span>{state.off[who] ? 'Signal off' : 'Signal on'}</span></button>
      )}
      {state.mode && <button type="button" onClick={() => startOver()}><Icon name="undo" size={20} /><span>Reset</span></button>}
    </div>
  )
  const page = state.mode === 'page'
  const size = page ? { width: demo.width, height: demo.height, transform: `scale(${scale ?? 1})` } : undefined
  const screen = (
    <div className={`demo-screen${state.ready[who] ? ' is-ready' : ''}${stopped ? ' is-stopped' : ''}`} style={page ? { width: demo.width * (scale ?? 1), height: demo.height * (scale ?? 1) } : undefined}>
      {state.people.map((i) => (
        <iframe key={`${run}:${i}:${state.tries[i] ?? 0}`} hidden={i !== who} ref={(el) => { if (el) frames.current[i] = el; else delete frames.current[i] }}
          src={`/demo/${demo.app}/?who=${i}&v=${state.version}`} title={`${demo.name}, sample, ${demo.people[i]}`} allow="" style={size} />
      ))}
      {!state.ready[who] && <img className="demo-poster" src={`/demo-${demo.app}.webp`} alt="" />}
      {!state.ready[who] && !state.error && <p className="demo-note" role="status">{downloaded() ? 'Starting…' : 'Starting… 11 MB the first time'}</p>}
      {(state.error || stopped) && (
        <div className="demo-note" role="alert">
          <p>{stopped ? 'The demo stopped.' : state.error === 'download' ? 'Could not start. Check the connection.' : 'Could not start.'}</p>
          <button type="button" className="btn amber" onClick={() => (stopped ? startOver(who) : state.people.includes(who) ? again() : show(who))}>Try again</button>
          <button type="button" className="btn ghost" onClick={watchInstead}>Watch the video</button>
        </div>
      )}
      <p className="demo-toast" role="status">{toast > 0 && 'Not in this demo'}</p>
    </div>
  )

  return (
    <div className={`demo${reduced ? ' still' : ''}`} ref={place} data-demo={tab}>
      {!modal && bar}
      <div className={`demo-device ${demo.device}`} style={{ maxWidth: demo.width * (scale ?? 1) + EDGE }}>
        {!page && (
          <button type="button" className="demo-start" ref={tryIt} onClick={press} style={{ aspectRatio: `${demo.width} / ${demo.height}` }} aria-label={`${full ? 'Go back to' : 'Try'} the ${demo.name}`}>
            <img src={`/demo-${demo.app}.webp`} alt="" width={demo.width} height={demo.height} loading="lazy" />
            <span className="btn amber"><Icon name="play" size={22} />{full ? 'Go back in' : 'Try it'}</span>
          </button>
        )}
        {state.mode && (
          <dialog className={full ? 'demo-win demo-full' : 'demo-win'} ref={dialog} aria-label={demo.name} onCancel={(e) => { e.preventDefault(); leave() }} onClose={(e) => { if (modal && !e.currentTarget.open) leave() }}>
            {full && bar}
            {screen}
          </dialog>
        )}
      </div>
      <ul className="demo-hints">
        {demo.hints.map((h) => <li key={h.text}><Icon name={h.icon} size={22} />{h.text}</li>)}
      </ul>
    </div>
  )
}
