#!/usr/bin/env node
// ============================================================
// What a demo puts in front of an app: its clock, storage and line to the
// server. Runs boot.js with stand-ins for the few browser things it touches.
//
//   node landing/scripts/check-demo-boot.mjs
// ============================================================

let pass = 0
let fail = 0
function check(label, actual, expected = true) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) pass += 1
  else fail += 1
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n       expected ${JSON.stringify(expected)}\n       got      ${JSON.stringify(actual)}`}`)
}

const RealDate = Date
const AT = RealDate.parse('2026-12-05T10:40:00.000Z')
const said = []
const heard = []
const went = []
const asked = []
const fetched = []
let line
const resigned = []
let filmFails = false
let resignation = () => Promise.resolve()
const parent = {
  // The page's fetch: the sample film is ten bytes, 0 to 9, and comes whole, as Cloudflare Pages sends it even for a range.
  fetch: async (url, init) => { fetched.push([String(url), init?.headers ?? null]); if (filmFails) throw new TypeError('Failed to fetch'); return new Response(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), { status: 200 }) },
  paddlepadDemos: { clock: { at: AT, began: RealDate.now() - 60_000 }, get sessions() { return sessions }, resign: (key) => { resigned.push(key); return resignation() } },
  postMessage: (message, origin, ports) => { said.push([message, origin]); if (ports) line = ports[0] },
  location: { replace: (to) => went.push(`parent ${to}`) },
}
const window = globalThis
// The page's own visibility, which boot.js wraps.
class Document { get visibilityState() { return pageHidden ? 'hidden' : 'visible' } }
let pageHidden = false
const document = Object.assign(new Document(), { documentElement: {}, events: [], dispatchEvent(event) { this.events.push([event.type, event.bubbles]); return true } })
const sessions = { 'umpire:1': { token: 'tok', me: { umpire: { name: 'C' } } }, 'player:1': { token: 'ptok', me: { player: { name: 'T' } } } }
Object.assign(globalThis, { Document, PopStateEvent: class extends Event { constructor(type, init) { super(type); this.state = init?.state ?? null } } })
Object.assign(globalThis, {
  window, parent, top: { location: { replace: (to) => went.push(`top ${to}`) } },
  location: { origin: 'https://x', href: 'https://x/demo/umpire/?who=1', search: '?who=1', replace: (to) => went.push(to), reload: () => went.push('reload') },
  addEventListener: (type, fn) => heard.push([type, fn]), dispatchEvent: (event) => { heard.filter(([t]) => t === event.type).forEach(([, fn]) => fn(event)); return true },
  MutationObserver: class { observe() {} disconnect() {} }, document,
})
// Just enough of an <img>: its src, and attributes.
class Element { setAttribute(name, value) { (this.attributes ??= {})[name] = String(value) } }
class HTMLImageElement extends Element { dataset = {} }
Object.defineProperty(HTMLImageElement.prototype, 'src', { configurable: true, get() { return this.shown ?? '' }, set(value) { this.shown = String(value) } })
// And of a <video>.
class HTMLMediaElement extends Element { dataset = {} }
Object.defineProperty(HTMLMediaElement.prototype, 'src', { configurable: true, get() { return this.shown ?? '' }, set(value) { this.shown = String(value) } })
Object.assign(globalThis, { Element, HTMLImageElement, HTMLMediaElement })
let elapsed = 0
Object.defineProperty(globalThis, 'performance', { value: { now: () => elapsed }, configurable: true, writable: true })
Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => 'a camera' }, configurable: true })
const { startDemo } = await import('../demo/boot.js')
const boot = { app: 'umpire', tab: 'umpires', tokenKey: 'paddlepad.token', storage: ({ token, me }) => ({ 'paddlepad.token': token, u: me.umpire }) }
startDemo(boot)
line.onmessage = ({ data }) => {
  asked.push(data)
  if (data.url === '/slow') return
  if (data.url.startsWith('/logos/')) return line.postMessage({ id: data.id, status: data.url.includes('none') ? 404 : 200, body: data.url.includes('none') ? { error: 'Not found' } : new Uint8Array([137, 80, 78, 71]), type: 'image/png' })
  line.postMessage({ id: data.id, ...(data.url === '/left-out' ? { status: 400, body: { error: 'Not in this demo.' }, notInDemo: true } : data.url === '/gone' ? { status: 204, body: null } : { status: 200, body: { hi: 1 } }) })
}

check('the clock has ticked since the demos were started, a minute ago', Math.abs(Date.now() - (AT + 60_000)) < 1000)
check('new Date() agrees, and a given date is left alone', [Math.abs(new Date().getTime() - Date.now()) < 50, new Date(0).getTime(), new Date() instanceof RealDate], [true, 0, true])
check('the app finds its own sign-in', [localStorage.getItem('paddlepad.token'), localStorage.getItem('u'), localStorage.getItem('none')], ['tok', '{"name":"C"}', null])
check('sessionStorage starts empty', sessionStorage.length, 0)
check('it says hello as itself, at its own address only', said[0], [{ demo: 'umpire:1', hello: true }, 'https://x'])

const call = (url, options) => fetch(`https://api.demo.invalid${url}`, options)
check('an answer comes back as a response', await (await call('/players?q=a', { method: 'POST', body: '{"n":1}', headers: { Authorization: 'Bearer tok' } })).json(), { hi: 1 })
check('the server is asked with method, address, token and body', [asked[0].method, asked[0].url, asked[0].token, asked[0].body], ['POST', '/players?q=a', 'tok', { n: 1 }])
check('two at once each get their own answer', (await Promise.all([call('/gone'), call('/b')])).map((r) => r.status), [204, 200])
await call('/left-out')
check('something left out is told to the page', said.at(-1), [{ demo: 'umpire:1', notInDemo: true }, 'https://x'])

// The sample film is a file beside the page: the page fetches it (this frame may not), ranges and all.
const sent = asked.length
filmFails = true
const lost = new HTMLMediaElement()
lost.src = 'https://x/demo/film.mp4'
await new Promise((done) => setTimeout(done, 0))
check('a film that does not come leaves the <video> its own address, so the app can say so and try again', lost.src, 'https://x/demo/film.mp4')
filmFails = false
fetched.length = 0
const part = await fetch('/demo/film.mp4', { headers: { Range: 'bytes=2-5' } })
check('a part of the film is cut from the whole film the page fetched', [part.status, part.headers.get('Content-Range'), [...new Uint8Array(await part.arrayBuffer())], fetched], [206, 'bytes 2-5/10', [2, 3, 4, 5], [['/demo/film.mp4', null]]])
const open = await fetch('/demo/film.mp4', { headers: { Range: 'bytes=7-' } })
const all = await fetch('/demo/film.mp4')
const beyond = await fetch('/demo/film.mp4', { headers: { Range: 'bytes=20-' } })
check('an open range, the whole film and a range past its end, from the same copy', [open.status, open.headers.get('Content-Range'), all.status, (await all.arrayBuffer()).byteLength, beyond.status, fetched.length], [206, 'bytes 7-9/10', 200, 10, 416, 1])
const v = new HTMLMediaElement()
const w = new HTMLMediaElement()
v.src = 'https://x/demo/film.mp4'
w.setAttribute('src', '/demo/film.mp4')
await new Promise((done) => setTimeout(done, 0))
check('a <video> of the film plays it from memory, and says what it was given', [v.src.startsWith('blob:'), w.src.startsWith('blob:'), v.dataset.demoSrc, w.dataset.demoSrc, fetched.length], [true, true, 'https://x/demo/film.mp4', '/demo/film.mp4', 1])
const other = new HTMLMediaElement()
other.src = 'https://elsewhere.invalid/clip.mp4'
check('any other <video> is left alone', other.src, 'https://elsewhere.invalid/clip.mp4')
await fetch('https://elsewhere.invalid/demo/film.mp4')
check('but one somewhere else goes to the server, as any address does', [fetched.length, asked.length], [1, sent + 1])
said.length = 0
check('the camera is refused, as a refused camera is', await navigator.mediaDevices.getUserMedia({ video: true }).then(() => 'a camera', (error) => error.name), 'NotAllowedError')
{
  const logo = 'https://api.demo.invalid/logos/f1?v=7'
  const a = new HTMLImageElement()
  const b = new HTMLImageElement()
  const before = asked.length
  a.src = logo
  b.setAttribute('src', logo)
  await new Promise((r) => setTimeout(r, 10))
  check('a logo at the api\u2019s address is asked of the page\u2019s server once, and shown from what it sends', [asked.slice(before).map((x) => [x.method, x.url]), a.src.startsWith('blob:'), b.src === a.src],
    [[['GET', '/logos/f1?v=7']], true, true])
  const c = new HTMLImageElement()
  c.src = '/demo/umpire/favicon.svg'
  c.setAttribute('src', '/demo/umpire/x.png')
  check('any other picture is left as it is', [c.src, c.attributes.src], ['/demo/umpire/favicon.svg', '/demo/umpire/x.png'])
  const d = new HTMLImageElement()
  d.src = 'https://api.demo.invalid/logos/none'
  await new Promise((r) => setTimeout(r, 10))
  check('a logo that is not there shows nothing, not the api\u2019s address', d.src, '')
}
check('and the page is told it is not in this demo', said, [[{ demo: 'umpire:1', notInDemo: true }, 'https://x']])

// Its own history: the page's is never touched.
const popped = []
heard.push(['popstate', (event) => popped.push(event.state)])
history.pushState({ a: 1 }, '', '/matches')
history.pushState({ a: 2 }, '', 'm1')
check('a step is kept here, as the path it names', [history.length, history.path, history.state], [3, '/m1', { a: 2 }])
history.replaceState({ a: 3 }, '')
check('replacing keeps the path', [history.length, history.path, history.state], [3, '/m1', { a: 3 }])
history.back()
check('Back moves at once, and says so after, as a browser does', [history.path, popped.length], ['/matches', 0])
await new Promise((r) => setTimeout(r, 0))
check('with the state it left', popped, [{ a: 1 }])
history.pushState(null, '', '/people')
check('a new step drops the ones ahead', [history.length, history.path], [3, '/people'])
history.go(-5)
history.forward()
check('going past either end does nothing', history.path, '/people')

// Shown and put away by the page.
const fromPage = (data, source = parent) => heard.filter(([t]) => t === 'message').forEach(([, fn]) => fn({ origin: 'https://x', source, data }))
document.events.length = 0
fromPage({ shown: false })
check('put away: hidden, and told as a browser tells it', [document.visibilityState, document.hidden, document.events], ['hidden', true, [['visibilitychange', true]]])
fromPage({ shown: false })
check('told twice, it changes once', document.events.length, 1)
fromPage({ shown: true })
check('shown again', [document.visibilityState, document.events.length], ['visible', 2])
pageHidden = true
check('the browser hiding the page still counts', document.visibilityState, 'hidden')
pageHidden = false
fromPage({ refresh: true })
check('up to date now: told, still shown', [document.visibilityState, document.events.length], ['visible', 3])
fromPage({ shown: false }, { other: true })
check('nobody but the page can say so', document.visibilityState, 'visible')
fromPage({ go: '/places/p1' })
await new Promise((r) => setTimeout(r, 0))
check('an alert’s page is gone to, as Back would come back from', [history.path, popped.length], ['/places/p1', 2])
fromPage({ go: 'https://elsewhere.example/' })
check('but only one of its own', history.path, '/places/p1')
fromPage({ go: '//elsewhere.example/x' })
fromPage({ go: '/\\elsewhere' })
check('nor a path that names another host', history.path, '/places/p1')
const before = new AbortController()
before.abort()
check('a call aborted beforehand says so', await call('/x', { signal: before.signal }).catch((e) => e.name), 'AbortError')
const during = new AbortController()
const waiting = call('/slow', { signal: during.signal }).catch((e) => e.name)
during.abort()
check('so does one aborted on the way', await waiting, 'AbortError')

const message = (data, extra = {}) => heard.filter(([t]) => t === 'message').forEach(([, fn]) => fn({ origin: 'https://x', source: parent, data, ...extra }))
const reaches = () => call('/x').then(() => true, (e) => e.constructor.name)
message({ signal: false }, { origin: 'https://evil' })
check('another site cannot switch the signal off', await reaches())
message({ signal: false }, { source: {} })
check('nor can another frame', await reaches())
const late = call('/x').then(() => true, (e) => e.constructor.name)
message({ signal: false })
check('an answer lost on the way back is a lost connection', await late, 'TypeError')
const count = asked.length
check('with the signal off nothing is asked', [await reaches(), asked.length === count], ['TypeError', true])
message({ signal: true })
check('and back on', await reaches())

localStorage.removeItem('u')
check('removing anything else does nothing', went, [])
localStorage.removeItem('paddlepad.token')
check('a token removed right after start does not reload, so the app shows its own sign-in', went, [])
localStorage.setItem('paddlepad.token', 'tok')
elapsed = 4000
localStorage.removeItem('paddlepad.token')
const settle = () => new Promise((done) => setTimeout(done))
await settle()
check('signing out asks the page to sign this person in again, then starts the app again', [resigned, went], [['umpire:1'], ['reload']])
// A person the page cannot sign in again (paused since) is not started on a token that is refused: the page is told, and the frame stays.
went.length = 0
said.length = 0
resignation = () => Promise.reject(new Error('Your access has been paused'))
localStorage.setItem('paddlepad.token', 'tok')
localStorage.removeItem('paddlepad.token')
await settle()
check('when the page cannot, the app is not started again, and the page is told', [went, said.filter(([m]) => m.failed)], [[], [[{ demo: 'umpire:1', failed: true }, 'https://x']]])
resignation = () => Promise.resolve()

// Signing out within 3 s of starting, after the visitor has tapped, starts it again too; once.
const tapped = (hasBeenActive) => Object.defineProperty(globalThis, 'navigator', { value: { userActivation: { hasBeenActive } }, configurable: true })
const signOut = async () => { went.length = 0; localStorage.setItem('paddlepad.token', 'tok'); localStorage.removeItem('paddlepad.token'); await settle(); return went.slice() }
elapsed = 1000
tapped(true)
check('signing out soon after a tap starts the app again', await signOut(), ['reload'])
tapped(false)
check('a token refused by itself at once, with no tap, does not', await signOut(), [])
tapped(true)
startDemo(boot)
check('a token refused at once after that restart does not loop, tap or not', await signOut(), [])

// A player's phone, as the app sees it: a push service and the permission given.
startDemo({ app: 'player', tab: 'players', tokenKey: 'paddlepad.player.token', storage: ({ token }) => ({ 'paddlepad.player.token': token }) })
const { pushManager } = await navigator.serviceWorker.ready
const sub = await pushManager.getSubscription()
check('a player has alerts on, at a push address the server takes', [sub?.endpoint, sub?.toJSON().keys.auth.length], ['https://fcm.googleapis.com/fcm/send/demo-player-1', 22])
check('and the permission is given without asking', [Notification.permission, await Notification.requestPermission(), typeof PushManager], ['granted', 'granted', 'function'])
await sub.unsubscribe()
check('turned off, it is gone; on again, it is back', [await pushManager.getSubscription(), (await pushManager.subscribe({})).endpoint], [null, 'https://fcm.googleapis.com/fcm/send/demo-player-1'])
await sub.unsubscribe()
startDemo({ app: 'player', tab: 'players', tokenKey: 'paddlepad.player.token', storage: ({ token }) => ({ 'paddlepad.player.token': token }) })
check('turned off, it stays off when the frame starts again (signing out)', await (await navigator.serviceWorker.ready).pushManager.getSubscription(), null)
await (await navigator.serviceWorker.ready).pushManager.subscribe({})

const opened = () => { went.length = 0; try { startDemo(boot); return 'ran' } catch { return went.join() } }
globalThis.location.search = '?who=7'
// Here top is a foreign page framing our landing page; only the landing page (the parent) may go back.
check('inside our landing page, for someone who is not there, the landing page goes to its tab and top does not', opened(), 'parent /#umpires')
globalThis.top = globalThis
globalThis.parent = globalThis
check('opened by itself it goes to its tab', opened(), '/#umpires')
globalThis.parent = { get paddlepadDemos() { throw new Error('denied') }, postMessage() {}, location: { replace: (to) => went.push(`parent ${to}`) } }
globalThis.top = { location: { replace: (to) => went.push(`top ${to}`) } }
globalThis.location.search = '?who=1'
went.length = 0
let refused
try { startDemo(boot); refused = 'ran' } catch (error) { refused = error.message }
check('a parent that refuses to show its demos is no session: one error, and only the frame itself goes to its tab', [refused, went.slice()], ['A demo only runs inside the landing page.', ['/#umpires']])
line.close()

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
process.exit(0)
