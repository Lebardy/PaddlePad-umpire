// ============================================================
// Runs before a demo app's own code (see build.mjs): its clock, its storage,
// and a fetch that asks the page's server. After this the app runs as it
// always does, but nothing it does leaves the page or stays on the device.
// ============================================================

import { setClock } from './clock.js'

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
    location.reload()
  }
  Object.defineProperty(window, 'localStorage', { value: local, configurable: true })
  Object.defineProperty(window, 'sessionStorage', { value: new MemoryStorage(), configurable: true })

  // The line to the server, and what is waiting on it.
  let signal = true
  const waiting = new Map()
  let asked = 0
  const { port1: line, port2 } = new MessageChannel()
  line.onmessage = ({ data }) => { waiting.get(data.id)?.(data); waiting.delete(data.id) }
  tell({ hello: true }, [port2])

  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.source !== window.parent || typeof event.data?.signal !== 'boolean') return
    signal = event.data.signal
    window.dispatchEvent(new Event(signal ? 'online' : 'offline'))
  })

  window.fetch = async (input, { method = 'GET', body, headers = {}, signal: abort } = {}) => {
    const stopped = () => { if (abort?.aborted) throw new DOMException('Aborted', 'AbortError') }
    stopped()
    if (!signal) throw new TypeError('Failed to fetch')
    const url = new URL(String(input), location.href)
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
