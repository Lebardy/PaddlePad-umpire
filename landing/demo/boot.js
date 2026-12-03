// ============================================================
// Runs before a demo app's own code (see build.mjs): its clock, its storage,
// and a fetch that asks the page's server. After this the app runs as it
// always does, but nothing it does leaves the page or stays on the device.
// ============================================================

import { setClock } from './clock.js'

// The api's address in the demo builds (build.mjs): nothing answers there.
const API = 'https://api.demo.invalid'
const FILM = '/demo/film.mp4'

class MemoryStorage {
  #items = new Map()
  onRemove = () => {}
  get length() { return this.#items.size }
  key(i) { return [...this.#items.keys()][i] ?? null }
  getItem(key) { return this.#items.get(String(key)) ?? null }
  setItem(key, value) { this.#items.set(String(key), String(value)) }
  removeItem(key) { if (this.#items.delete(String(key))) this.onRemove(String(key)) }
  clear() { this.#items.clear() }
}

/**
 * @param {object} demo
 * @param {string} demo.app       'umpire', 'player' or 'admin'
 * @param {string} demo.tab       the landing tab it belongs to
 * @param {string} demo.tokenKey  removing this key is signing out, which starts the app again
 * @param {(session: object) => object} demo.storage  what the app finds in localStorage
 */
export function startDemo({ app, tab, tokenKey, storage }) {
  const started = performance.now()
  const who = Number(new URLSearchParams(location.search).get('who') ?? 0)
  let demos = null
  let back = window // the window that goes back to its tab
  try { demos = window.top === window ? null : window.parent.paddlepadDemos; back = window.parent } catch { demos = null }
  const session = demos?.sessions[`${app}:${who}`]
  // Opened by itself, or inside a page that will not show its demos: go back to the tab.
  // The parent goes only when it is our own page (its demos read worked); a foreign page is never touched.
  if (!session) {
    back.location.replace(`/#${tab}`)
    throw new Error('A demo only runs inside the landing page.')
  }
  const here = `${app}:${who}`
  const tell = (message, ...rest) => window.parent.postMessage({ demo: here, ...message }, location.origin, ...rest)

  setClock(demos.clock)
  // The app's own history, kept here: a frame's pushState adds steps to the page's history, and the page's
  // Back (or a phone's) would then go back inside the app instead of closing the demo.
  const steps = [{ state: null, path: '/' }]
  let step = 0
  const go = (n = 0) => {
    const to = step + n
    if (n === 0 || to < 0 || to >= steps.length) return
    step = to
    setTimeout(() => window.dispatchEvent(new PopStateEvent('popstate', { state: steps[step].state })))
  }
  const path = (url) => (url == null ? steps[step].path : new URL(String(url), `http://demo${steps[step].path}`).pathname)
  Object.defineProperty(window, 'history', { configurable: true, value: {
    get length() { return steps.length }, get state() { return steps[step].state }, get path() { return steps[step].path },
    scrollRestoration: 'manual',
    pushState(state, _title, url) { steps.splice(step + 1, Infinity, { state, path: path(url) }); step += 1 },
    replaceState(state, _title, url) { steps[step] = { state, path: path(url) } },
    go, back: () => go(-1), forward: () => go(1),
  } })
  const local = new MemoryStorage()
  for (const [key, value] of Object.entries(storage(session))) local.setItem(key, typeof value === 'string' ? value : JSON.stringify(value))
  // A token refused at once would reload forever, so within 3 s only a visitor who has tapped starts it again, and only once.
  const restarted = window.name === 'demo-restarted'
  window.name = ''
  local.onRemove = (key) => {
    if (key !== tokenKey) return
    const soon = performance.now() - started <= 3000
    if (soon && (restarted || !navigator.userActivation?.hasBeenActive)) return
    if (soon) window.name = 'demo-restarted'
    // The page signs this person in again first, for the token that was refused may be a paused person's. If it cannot, the frame is not started on a token that will not work: the page is told.
    const again = demos.resign?.(here)
    if (!again) return location.reload()
    again.then(() => location.reload(), () => tell({ failed: true }))
  }
  Object.defineProperty(window, 'localStorage', { value: local, configurable: true })
  Object.defineProperty(window, 'sessionStorage', { value: new MemoryStorage(), configurable: true })

  // Alerts: a phone's push service, as far as the app can tell. The server's alert goes to the page, which draws it.
  if (app === 'player') {
    const endpoint = `https://fcm.googleapis.com/fcm/send/demo-player-${who}`
    const keys = { p256dh: `B${'A'.repeat(86)}`, auth: 'A'.repeat(22) }
    // On or off as the server has it for this evening, kept by the page: signing out removes the row and starts the frame again.
    const alertsOn = (demos.alertsOn ??= {})
    const on = () => alertsOn[here] ?? true // the evening's players have alerts on
    const subscription = { endpoint, keys, toJSON: () => ({ endpoint, keys }), unsubscribe: async () => { alertsOn[here] = false; return true } }
    const pushManager = { getSubscription: async () => (on() ? subscription : null), subscribe: async () => { alertsOn[here] = true; return subscription } }
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve({ pushManager }) } })
    Object.defineProperty(window, 'PushManager', { configurable: true, value: function PushManager() {} })
    Object.defineProperty(window, 'Notification', { configurable: true, value: { permission: 'granted', requestPermission: async () => 'granted' } })
  }

  // The camera: filming is not in the demos, so asking for it says so, as a refused camera would.
  if (navigator.mediaDevices) {
    navigator.mediaDevices.getUserMedia = async () => {
      tell({ notInDemo: true })
      throw new DOMException('Not in this demo.', 'NotAllowedError')
    }
  }

  // The line to the server, and what is waiting on it.
  let signal = true
  const waiting = new Map()
  let asked = 0
  const { port1: line, port2 } = new MessageChannel()
  line.onmessage = ({ data }) => { waiting.get(data.id)?.(data); waiting.delete(data.id) }
  tell({ hello: true }, [port2])

  // Logos: the apps put the api's address in an <img>, which a frame may not load (img-src). The page's server
  // sends the picture instead, before the browser tries the address.
  const pictures = new Map()
  const picture = (address) => {
    if (!pictures.has(address)) {
      const at = new URL(address)
      pictures.set(address, new Promise((done) => {
        const id = ++asked
        waiting.set(id, (reply) => done(reply.status === 200 && reply.body ? URL.createObjectURL(new Blob([reply.body], { type: reply.type ?? 'image/png' })) : ''))
        line.postMessage({ id, method: 'GET', url: at.pathname + at.search })
      }))
    }
    return pictures.get(address)
  }
  const ownSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')
  const ownSet = Element.prototype.setAttribute
  const swap = (img, value) => {
    if (typeof value !== 'string' || !value.startsWith(`${API}/`)) return false
    img.dataset.demoSrc = value
    picture(value).then((made) => { if (img.dataset.demoSrc === value) ownSrc.set.call(img, made) })
    return true
  }
  Object.defineProperty(HTMLImageElement.prototype, 'src', { configurable: true, get: ownSrc.get, set(value) { if (!swap(this, value)) ownSrc.set.call(this, value) } })

  // The sample film: some hosts answer a request for part of a file with all of it (Cloudflare Pages), and then
  // a <video> cannot jump to a moment. So the page fetches the whole film once, a <video> plays it from memory,
  // and a fetch for part of it is cut from that copy.
  let whole = null
  const film = () => (whole ??= window.parent.fetch(FILM).then((answer) => {
    if (!answer.ok) throw new TypeError('Failed to fetch')
    return answer.blob()
  }).catch((error) => { whole = null; throw error }))
  const ownVideoSrc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')
  const swapFilm = (video, value) => {
    if (typeof value !== 'string' || new URL(value, location.href).href !== new URL(FILM, location.href).href) return false
    video.dataset.demoSrc = value
    // If it does not come, the address itself: the app's own error and Try again then work as they do.
    film().then((blob) => { if (video.dataset.demoSrc === value) ownVideoSrc.set.call(video, URL.createObjectURL(blob)) }, () => { if (video.dataset.demoSrc === value) ownVideoSrc.set.call(video, value) })
    return true
  }
  Object.defineProperty(HTMLMediaElement.prototype, 'src', { configurable: true, get: ownVideoSrc.get, set(value) { if (!swapFilm(this, value)) ownVideoSrc.set.call(this, value) } })

  Element.prototype.setAttribute = function setAttribute(name, value) {
    if (String(name).toLowerCase() === 'src') {
      if (this instanceof HTMLImageElement && swap(this, String(value))) return
      if (this instanceof HTMLMediaElement && swapFilm(this, String(value))) return
    }
    ownSet.call(this, name, value)
  }

  // Shown or put away by the page, as a phone shows an app or puts it in the background: the umpire app
  // sends what it holds, the player app brings itself up to date. The browser's own hiding still counts.
  let shown = true
  const own = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState').get
  const state = () => (own.call(document) === 'hidden' || !shown ? 'hidden' : 'visible')
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: state })
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => state() === 'hidden' })
  const changed = () => document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))

  // From the page: the signal, shown or not, up to date now (after Tonight's job), go to an alert's page.
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.source !== window.parent) return
    const { data } = event
    if (typeof data?.signal === 'boolean') {
      signal = data.signal
      window.dispatchEvent(new Event(signal ? 'online' : 'offline'))
    }
    if (typeof data?.shown === 'boolean' && data.shown !== shown) {
      shown = data.shown
      changed()
    }
    if (data?.refresh === true) changed()
    if (typeof data?.go === 'string' && /^\/(?![/\\])/.test(data.go)) {
      window.history.pushState(null, '', data.go)
      window.dispatchEvent(new PopStateEvent('popstate'))
    }
  })

  window.fetch = async (input, { method = 'GET', body, headers = {}, signal: abort } = {}) => {
    const stopped = () => { if (abort?.aborted) throw new DOMException('Aborted', 'AbortError') }
    stopped()
    if (!signal) throw new TypeError('Failed to fetch')
    const url = new URL(String(input), location.href)
    // The sample film is a file beside the page (bucket.js): the page fetches it, as this frame may not; a range is cut here.
    if (url.origin === location.origin && url.pathname === FILM) {
      const blob = await film()
      stopped()
      const range = /^bytes=(\d+)-(\d*)$/.exec(new Headers(headers).get('Range') ?? '')
      if (!range) return new Response(blob, { status: 200, headers: { 'Content-Type': 'video/mp4' } })
      const from = Number(range[1])
      const to = Math.min(range[2] ? Number(range[2]) : blob.size - 1, blob.size - 1)
      if (from > to) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${blob.size}` } })
      return new Response(blob.slice(from, to + 1), { status: 206, headers: { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${from}-${to}/${blob.size}` } })
    }
    const id = ++asked
    const reply = await new Promise((done, stop) => {
      waiting.set(id, done)
      abort?.addEventListener('abort', () => { waiting.delete(id); stop(new DOMException('Aborted', 'AbortError')) }, { once: true })
      line.postMessage({ id, method, url: url.pathname + url.search, token: headers.Authorization?.replace(/^Bearer /, ''), body: body === undefined ? undefined : JSON.parse(body) })
    })
    // Lost on the way back too, as a real connection would be.
    if (!signal) throw new TypeError('Failed to fetch')
    if (reply.notInDemo) tell({ notInDemo: true })
    const empty = reply.body === null || reply.status === 204
    return new Response(empty ? null : JSON.stringify(reply.body), { status: reply.status, headers: { 'Content-Type': 'application/json' } })
  }

  // Ready once the app has drawn something.
  const drawn = new MutationObserver(() => {
    if (!document.getElementById('root')?.firstElementChild) return
    drawn.disconnect()
    setTimeout(() => tell({ ready: true }), 250)
  })
  drawn.observe(document.documentElement, { childList: true, subtree: true })
}
