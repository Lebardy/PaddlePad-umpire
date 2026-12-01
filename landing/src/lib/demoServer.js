// ============================================================
// The one server every demo on the page shares: started by the first Try
// it, ended by Reset or by closing the page. Frames find their clock and
// sign-in on window.paddlepadDemos and send a line through hello.
// ============================================================

let current = null
let run = 0
const listeners = new Set()

export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
/** Which server this is: goes up at every reset, so frames of the last one go. */
export const serverRun = () => run

async function begin() {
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
  const signing = new Map()
  const mine = run
  let asked = 0
  let dead = null
  // A worker that dies leaves no one waiting for ever, and the next Try it starts a new one.
  const died = (error) => {
    dead = error
    for (const [, { stop }] of signing) stop(error)
    signing.clear()
    if (run === mine) current = null
  }
  try {
    await new Promise((done, stop) => {
      worker.onerror = (event) => { const error = new Error(event.message || 'The server stopped.'); stop(error); died(error) }
      worker.onmessage = ({ data }) => {
        if (data.started) done()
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
  } catch (error) {
    worker.terminate()
    throw error
  }
  window.paddlepadDemos = { clock, sessions: {} }
  const onHello = (event) => {
    if (event.origin !== location.origin || !event.data?.hello || !event.ports[0]) return
    worker.postMessage({ connect: true }, [event.ports[0]])
  }
  addEventListener('message', onHello)
  return {
    async signIn(app, who) {
      const key = `${app}:${who}`
      if (window.paddlepadDemos.sessions[key]) return
      if (dead) throw dead
      const id = ++asked
      const session = await new Promise((done, stop) => { signing.set(id, { done, stop }); worker.postMessage({ signIn: { id, app, who } }) })
      if (window.paddlepadDemos) window.paddlepadDemos.sessions[key] = session
    },
    end() { removeEventListener('message', onHello); worker.terminate(); delete window.paddlepadDemos; died(new Error('The demo was ended.')) },
  }
}

/** The server, started if it is not; a start that failed may be tried again. */
export function server() {
  current ??= begin().catch((error) => { current = null; throw error })
  return current
}

/** Ends this evening and everything done in it; the next Try it starts a new one. */
export async function reset() {
  const ending = current
  current = null
  run += 1
  for (const fn of listeners) fn()
  await ending?.then((s) => s.end(), () => {})
}
