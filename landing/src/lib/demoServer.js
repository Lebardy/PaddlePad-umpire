// ============================================================
// The one server every demo on the page shares: started by the first Try
// it, ended by Reset or by closing the page. Frames find their clock and
// sign-in on window.paddlepadDemos and send a line through hello.
// ============================================================

let current = null
let run = 0
let crash = -1
let quit = () => {} // ends the server that is starting or running
let fetched = false
let alert = null
const listeners = new Set()
const tell = () => { for (const fn of listeners) fn() }

export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
/** Which server this is: goes up at every reset, so frames of the last one go. */
export const serverRun = () => run
/** Its files have come once in this page; a start after that finds them kept. */
export const downloaded = () => fetched
/** The run whose server died on its own, after it had started; frames of it say so. */
export const crashed = () => crash
/** The newest alert the server sent: { n, run, who, title, body, url }, or null. n goes up with each. */
export const latestAlert = () => alert

async function begin(own) {
  const mine = run
  // The real clock, taken once; the server and every frame count from it.
  const began = Date.now()
  const stopped = new AbortController()
  quit = () => stopped.abort(new Error('The demo was ended.'))
  // A file that does not arrive is told apart from a start that failed after it came.
  const get = async (file, read, options) => {
    try {
      const answer = await fetch(`/demo/${file}`, { signal: stopped.signal, ...options })
      if (!answer.ok) throw new Error(`The demo’s files did not arrive (${answer.status}).`)
      return await answer[read]()
    } catch (error) {
      throw stopped.signal.aborted ? error : Object.assign(error, { download: true })
    }
  }
  // Asked anew each time, so after a deploy the rest comes from the same build and not from the browser's cache.
  const about = await get('evening.json', 'json', { cache: 'no-cache' })
  const image = await get(`evening-${about.version}.bin`, 'blob')
  stopped.signal.throwIfAborted()
  fetched = true
  const worker = new Worker(`/demo/server/${about.worker}`, { type: 'module' })
  const clock = { at: Date.parse(about.at), began }
  const demos = { clock, sessions: {} }
  // The person's token was refused or they signed out: a new sign-in, or the reason there is none (paused since).
  demos.resign = (key) => { delete demos.sessions[key]; const [app, who] = key.split(':'); return signIn(app, who) }
  const signing = new Map()
  const jobs = new Map()
  let asked = 0
  let over = null
  const onHello = (event) => {
    if (event.origin !== location.origin || !event.data?.hello || !event.ports[0]) return
    worker.postMessage({ connect: true }, [event.ports[0]])
  }
  // The one way a server ends, by Reset or by dying: once, and only its own traces.
  const end = (error = new Error('The demo was ended.')) => {
    if (over) return
    over = error
    removeEventListener('message', onHello)
    worker.terminate()
    if (window.paddlepadDemos === demos) delete window.paddlepadDemos
    for (const { stop } of [...signing.values(), ...jobs.values()]) stop(error)
    signing.clear()
    jobs.clear()
  }
  let started = false
  try {
    await new Promise((done, stop) => {
      stopped.signal.addEventListener('abort', () => stop(stopped.signal.reason))
      worker.onerror = (event) => {
        // No message: the worker's own file did not load.
        const error = Object.assign(new Error(event.message || 'The server stopped.'), { download: !event.message && !started })
        if (!started) return stop(error)
        end(error)
        if (own()) current = null
        if (run === mine) { crash = mine; tell() }
      }
      worker.onmessage = ({ data }) => {
        if (data.started) { started = true; done() }
        else if (data.started === false) stop(new Error(data.error))
        // To a player's phone: the endpoint ends in the person's number (boot.js).
        else if (data.alert) { alert = { ...data.alert, n: (alert?.n ?? 0) + 1, run: mine, who: Number(data.alert.endpoint.split('-').at(-1)) }; tell() }
        else if (data.tonight) {
          const wait = jobs.get(data.tonight)
          jobs.delete(data.tonight)
          if (data.ok) wait?.done()
          else wait?.stop(new Error(data.error ?? 'Tonight’s job did not run.'))
        }
        else if (data.signedIn) {
          const wait = signing.get(data.signedIn)
          signing.delete(data.signedIn)
          if (data.error) wait?.stop(new Error(data.error))
          else wait?.done(data.session)
        }
      }
      worker.postMessage({ start: { clock, image, people: about.people, tonightJob: about.tonightJob } })
    })
    stopped.signal.throwIfAborted()
  } catch (error) {
    end(error)
    throw error
  }
  async function signIn(app, who) {
    const key = `${app}:${who}`
    if (demos.sessions[key]) return
    if (over) throw over
    const id = ++asked
    const session = await new Promise((done, stop) => { signing.set(id, { done, stop }); worker.postMessage({ signIn: { id, app, who } }) })
    demos.sessions[key] = session
  }
  stopped.signal.addEventListener('abort', () => end())
  window.paddlepadDemos = demos
  addEventListener('message', onHello)
  return {
    version: about.version,
    /** Tonight's job: the prepared result goes in through the real route. */
    tonight() {
      if (over) return Promise.reject(over)
      const id = ++asked
      return new Promise((done, stop) => { jobs.set(id, { done, stop }); worker.postMessage({ tonight: id }) })
    },
    signIn,
  }
}

/** The server, started if it is not; a start that failed may be tried again. */
export function server() {
  if (!current) {
    crash = -1
    const starting = begin(() => current === starting).catch((error) => { if (current === starting) current = null; throw error })
    current = starting
  }
  return current
}

/** Ends this evening and everything done in it; the next Try it starts a new one. */
export function reset() {
  quit()
  current = null
  run += 1
  tell()
}
