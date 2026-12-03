import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { crashed, downloaded, latestAlert, reset, server, serverRun, subscribe } from '../lib/demoServer.js'
import { DEMOS, EDGE, demoTabs, frameScale, tooSmall } from '../lib/demos.js'
import { jump, jumping, subscribeJump, take } from '../lib/jump.js'
import { TABS } from '../lib/tabs.js'
import { useReducedMotion } from '../lib/hooks.js'
import Icon from './Icon.jsx'
import './DemoFrame.css'

// error: false, 'download' (its files did not arrive) or 'other'. tries: how often each person's frame was loaded anew.
const CLOSED = { run: -1, mode: null, people: [], who: 0, ready: {}, off: {}, error: false, tries: {} }

// One app to try. A picture and Try it first; the app and the server it
// shares with the other demos are fetched only then. It stays running when
// the tab changes; Reset ends every demo on the page and starts this one anew.
// The bar's app switch moves to another demo the way this one is shown.
export default function DemoFrame({ tab, demo }) {
  const reduced = useReducedMotion()
  const run = useSyncExternalStore(subscribe, serverRun)
  const died = useSyncExternalStore(subscribe, crashed)
  const alert = useSyncExternalStore(subscribe, latestAlert)
  const wanted = useSyncExternalStore(subscribeJump, jumping)
  const place = useRef(null)
  const dialog = useRef(null)
  const tryIt = useRef(null)
  const leaving = useRef(false)
  const alertPath = useRef({}) // an alert's path for a frame not yet drawn, by `${run}:${who}`
  const latest = useRef(null)
  const stepped = useRef(false)
  const toApp = useRef(false)
  const focusApp = () => place.current?.querySelector('.demo-apps [aria-pressed="true"]')?.focus({ preventScroll: true })
  const frames = useRef({})
  const [scale, setScale] = useState(null)
  const [inView, setInView] = useState(false) // its tab is the one shown
  const showing = useRef({})
  const later = useRef({})
  const [kept, setKept] = useState(CLOSED)
  const [shown, setShown] = useState(false) // the full-screen panel
  const [toast, setToast] = useState(null) // { text }, a new one each time
  const [seen, setSeen] = useState(0) // the last alert put away
  const [busy, setBusy] = useState(false) // Tonight's job running
  const [small, setSmall] = useState(() => tooSmall(demo, window.innerWidth)) // the window is under what this demo's app needs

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
      setInView(Boolean(place.current?.clientWidth))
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

  useEffect(() => {
    const check = () => setSmall(tooSmall(demo, window.innerWidth))
    check()
    addEventListener('resize', check)
    return () => removeEventListener('resize', check)
  }, [demo])
  // Turned too small while open (a tablet turned upright): the demo is put away, and what was done stays for when it is wide again.
  useEffect(() => {
    if (!small || !state.mode) return
    if (modal) leave()
    else if (open) change({ mode: null })
  }, [small]) // eslint-disable-line react-hooks/exhaustive-deps

  // What the apps say: one has drawn itself, or was asked for something left out.
  useEffect(() => {
    const hear = (event) => {
      if (event.origin !== location.origin) return
      const i = Object.keys(frames.current).find((k) => frames.current[k]?.contentWindow === event.source)
      if (i === undefined || event.data?.demo !== `${demo.app}:${i}`) return
      // Also after signing out inside it, which starts it again with its signal back.
      // A frame that draws late takes the error away.
      if (event.data.ready) {
        // An alert's page for a person whose frame was not open when it was tapped.
        const path = alertPath.current[`${run}:${i}`]
        if (path) { delete alertPath.current[`${run}:${i}`]; event.source.postMessage({ go: path }, location.origin) }
        change((was) => ({ ready: { ...was.ready, [i]: true }, off: { ...was.off, [i]: false }, error: Number(i) === was.who ? false : was.error }))
      }
      // Its sign-in was refused and the page could not make a new one (a person paused since): the frame goes, and Try again signs in anew.
      if (event.data.failed) change((was) => ({ people: was.people.filter((p) => String(p) !== i), ready: { ...was.ready, [i]: false }, error: Number(i) === was.who ? 'other' : was.error }))
      if (event.data.notInDemo) say('Not in this demo')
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
    const timer = setTimeout(() => setToast(null), 2500)
    return () => clearTimeout(timer)
  }, [toast])

  // An alert to one of this demo's players, drawn over the app as the phone would; it goes after 8 s.
  const ringing = Boolean(demo.job && state.mode && open && inView && alert && alert.run === run && alert.n > seen)
  useEffect(() => {
    if (!ringing) return
    // On the page the app's top can be under the bars; bring the card out from under them.
    place.current?.querySelector('.demo-alert')?.scrollIntoView({ block: 'nearest' })
    const timer = setTimeout(() => setSeen(alert.n), 8000)
    return () => clearTimeout(timer)
  }, [ringing, alert])

  // Another demo's app switch chose this one: open it as that one was, after the tab has changed.
  useEffect(() => {
    if (wanted?.tab !== tab) return
    const it = take(tab)
    if (!it) return
    if (tooSmall(demo, window.innerWidth)) return // the notice is shown instead
    const fits = frameScale({ width: demo.width, room: place.current?.clientWidth ?? 0, screen: window.innerWidth }) !== null
    const mode = it.full || !fits ? 'full' : 'page'
    if (it.full) {
      // That demo's step in the history is this one's now.
      stepped.current = true
      leaving.current = false
      setShown(true)
    } else if (mode === 'full') openFull()
    else requestAnimationFrame(() => {
      place.current?.scrollIntoView({ block: 'start' })
      // Showing the dialog takes focus; if it is not shown yet, the effect below puts focus back on the button.
      if (dialog.current?.open) focusApp()
      else toApp.current = true
    })
    show(state.mode ? who : 0, mode)
    // Only a new jump opens it; what it reads besides is as it stands then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted])

  // Each frame is told when it is shown and when it is put away (boot.js), as a phone does with an app.
  // Put away at once, shown a moment later: the app being left (in this demo or another) sends what it
  // holds first, so the one shown finds it on the server.
  useEffect(() => {
    for (const i of state.people) {
      if (!state.ready[i]) continue
      const key = `${run}:${i}:${state.tries[i] ?? 0}`
      const now = open && inView && i === who
      // It drew itself shown; only a change is news.
      if ((showing.current[key] ?? true) === now) continue
      showing.current[key] = now
      clearTimeout(later.current[key])
      if (now) later.current[key] = setTimeout(() => post(i, { shown: true }), 300)
      else post(i, { shown: false })
    }
  })

  const say = (text) => setToast({ text })
  const post = (i, message) => frames.current[i]?.contentWindow?.postMessage(message, location.origin)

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
    setToast(null)
    reset()
    show(i, mode)
  }
  function watchInstead() {
    // The video is on See it only: open that tab, then go down to it. Full screen, after the step back has landed.
    const go = () => {
      history.replaceState(null, '', '#see-it')
      dispatchEvent(new HashChangeEvent('hashchange'))
      setTimeout(() => document.querySelector('.watch')?.scrollIntoView(), 100)
    }
    if (!full) return go()
    addEventListener('popstate', () => setTimeout(go), { once: true })
    leave()
  }
  // Another person: their app, brought up to date with what the others did meanwhile (shown again, below).
  function pick(i) {
    show(i)
  }
  function jumpTo(to) {
    // Full screen, the step in the history goes with it, so Back still closes whichever demo is shown.
    if (modal) {
      stepped.current = false
      setShown(false)
    }
    jump(to, modal)
  }
  async function runJob() {
    if (busy) return
    const mine = serverRun()
    setBusy(true)
    try {
      await (await server()).tonight()
      for (const i of state.people) post(i, { refresh: true })
      say('Ratings updated · prepared result')
    } catch {
      if (serverRun() === mine) say('Tonight’s job did not run')
    } finally {
      setBusy(false)
    }
  }
  function openAlert() {
    setSeen(alert.n)
    show(alert.who)
    if (state.ready[alert.who]) post(alert.who, { go: alert.url })
    else alertPath.current[`${run}:${alert.who}`] = alert.url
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
      if (toApp.current) { toApp.current = false; focusApp() }
      return () => box.close()
    }
    box.showModal()
    const back = () => {
      leaving.current = false
      stepped.current = false
      setShown(false)
      // Reached by the app switch, the page's address still names the tab it started on.
      if (location.hash !== `#${tab}`) history.replaceState(history.state, '', `#${tab}`)
      requestAnimationFrame(() => tryIt.current?.focus())
    }
    addEventListener('popstate', back)
    return () => { removeEventListener('popstate', back); if (box.open) box.close() }
  }, [open, full, tab])

  const tabs = demoTabs(TABS)
  const bar = (
    <div className={`demo-bar${state.mode === 'page' ? ' is-open' : ''}`}>
      {modal && <button type="button" onClick={leave}><Icon name="prev" size={20} /><span>Back</span></button>}
      <span className="sample-chip">Sample</span>
      {state.mode && tabs.length > 1 ? (
        <span className="demo-apps" role="group" aria-label="App">
          {tabs.map((t) => <button type="button" key={t} aria-pressed={t === tab} onClick={() => t !== tab && jumpTo(t)}><Icon name={DEMOS[t].icon} size={20} /><span>{DEMOS[t].role}</span></button>)}
        </span>
      ) : <span className="demo-name">{demo.name}</span>}
      {state.mode && <button type="button" onClick={() => startOver()}><Icon name="undo" size={20} /><span>Reset</span></button>}
      {state.mode && (
        <span className="demo-tools">
          {demo.people.length > 1 && (
            <span className="demo-people" role="group" aria-label="Who you are">
              {demo.people.map((name, i) => <button type="button" key={name} data-short={name[0]} aria-pressed={who === i} onClick={() => pick(i)}><Icon name={demo.icons?.[i] ?? demo.icon} size={20} /><span>{demo.roles?.[i] ?? demo.role} {name}</span></button>)}
            </span>
          )}
          {demo.signal && (
            <button type="button" aria-pressed={Boolean(state.off[who])} onClick={flipSignal}><Icon name={state.off[who] ? 'offline' : 'signal'} size={20} /><span>{state.off[who] ? 'Signal off' : 'Signal on'}</span></button>
          )}
          {demo.job && <button type="button" disabled={busy} onClick={runJob}><Icon name="moon" size={20} /><span>Tonight’s job</span></button>}
        </span>
      )}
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
      <div aria-live="polite">
        {ringing && (
          <button type="button" className="demo-alert" onClick={openAlert}>
            <Icon name="bell" size={22} />
            <span><b>{alert.title}</b>{alert.body}<small>Sample alert · {demo.role} {demo.people[alert.who]}</small></span>
          </button>
        )}
      </div>
      <p className="demo-toast" role="status">{toast?.text}</p>
    </div>
  )

  return (
    <div className={`demo${reduced ? ' still' : ''}`} ref={place} data-demo={tab}>
      {!modal && bar}
      <div className={`demo-device ${demo.device}`} style={{ maxWidth: demo.width * (scale ?? 1) + EDGE }}>
        {!page && small && (
          <div className="demo-start is-notice" style={{ aspectRatio: `${demo.width} / ${demo.height}` }}>
            <img src={`/demo-${demo.app}.webp`} alt="" width={demo.width} height={demo.height} loading="lazy" />
            <p className="demo-note" role="status"><Icon name="tablet" size={22} /> Made for a laptop or tablet</p>
          </div>
        )}
        {!page && !small && (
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
