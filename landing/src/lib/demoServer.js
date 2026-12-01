// ============================================================
// The one server every demo on the page shares: started by the first Try
// it, ended by Reset or by closing the page. Frames find their clock and
// sign-in on window.paddlepadDemos and send a line through hello.
// ============================================================

let current = null
let run = 0
let crash = -1
const listeners = new Set()
const tell = () => { for (const fn of listeners) fn() }

export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
/** Which server this is: goes up at every reset, so frames of the last one go. */
export const serverRun = () => run
/** The run whose server died on its own, after it had started; frames of it say so. */
export const crashed = () => crash

async function begin(own) {
  const mine = run
  // The real clock, taken once; the server and every frame count from it.
  const began = Date.now()
  const get = async (file) => {
    const answer = await fetch(`/demo/${file}`)
    if (!answer.ok) throw new Error(`The demo’s files did not arrive (${answer.status}).`)
    return answer
  }
  const [about, image] = await Promise.all([get('evening.json').then((r) => r.json()), get('evening.bin').then((r) => r.blob())])
  const worker = new Worker('/demo/server/worker.js', { type: 'module' })
  const clock = { at: Date.parse(about.at), began }
  const demos = { clock, sessions: {} }
  const signing = new Map()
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
    for (const { stop } of signing.values()) stop(error)
    signing.clear()
  }
  let started = false
  try {
    await new Promise((done, stop) => {
      worker.onerror = (event) => {
        const error = new Error(event.message || 'The server stopped.')
        if (!started) return stop(error)
        end(error)
        if (own()) current = null
        if (run === mine) { crash = mine; tell() }
      }
      worker.onmessage = ({ data }) => {
        if (data.started) { started = true; done() }
        else if (data.started === false) stop(new Error(data.error))
        else if (data.signedIn) {
          const wait = signing.get(data.signedIn)
          signing.delete(data.signedIn)
          if (data.error) wait?.stop(new Error(data.error))
          else wait?.done(data.session)
        }
      }
      worker.postMessage({ start: { clock, image, people: about.people } })
    })
    // Reset came while it was starting: this one is not wanted any more.
    if (run !== mine) throw new Error('The demo was ended.')
  } catch (error) {
    end(error)
    throw error
  }
  window.paddlepadDemos = demos
  addEventListener('message', onHello)
  return {
    async signIn(app, who) {
      const key = `${app}:${who}`
      if (demos.sessions[key]) return
      if (over) throw over
      const id = ++asked
      const session = await new Promise((done, stop) => { signing.set(id, { done, stop }); worker.postMessage({ signIn: { id, app, who } }) })
      demos.sessions[key] = session
    },
    end: () => end(),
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
export async function reset() {
  const ending = current
  current = null
  run += 1
  tell()
  await ending?.then((s) => s.end(), () => {})
}
