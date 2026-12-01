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
let line
const parent = {
  paddlepadDemos: { clock: { at: AT, began: RealDate.now() - 60_000 }, sessions: { 'umpire:1': { token: 'tok', me: { umpire: { name: 'C' } } } } },
  postMessage: (message, origin, ports) => { said.push([message, origin]); if (ports) line = ports[0] },
  location: { replace: (to) => went.push(`parent ${to}`) },
}
const window = globalThis
Object.assign(globalThis, {
  window, parent, top: { location: { replace: (to) => went.push(`top ${to}`) } },
  location: { origin: 'https://x', href: 'https://x/demo/umpire/?who=1', search: '?who=1', replace: (to) => went.push(to), reload: () => went.push('reload') },
  addEventListener: (type, fn) => heard.push([type, fn]), dispatchEvent: (event) => { heard.filter(([t]) => t === event.type).forEach(([, fn]) => fn(event)); return true },
  MutationObserver: class { observe() {} disconnect() {} }, document: { documentElement: {} },
})
let elapsed = 0
Object.defineProperty(globalThis, 'performance', { value: { now: () => elapsed }, configurable: true, writable: true })
const { startDemo } = await import('../demo/boot.js')
const boot = { app: 'umpire', tab: 'umpires', tokenKey: 'paddlepad.token', storage: ({ token, me }) => ({ 'paddlepad.token': token, u: me.umpire }) }
startDemo(boot)
line.onmessage = ({ data }) => {
  asked.push(data)
  if (data.url === '/slow') return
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
check('signing out starts the app again', went, ['reload'])

// Signing out within 3 s of starting, after the visitor has tapped, starts it again too; once.
const tapped = (hasBeenActive) => Object.defineProperty(globalThis, 'navigator', { value: { userActivation: { hasBeenActive } }, configurable: true })
const signOut = () => { went.length = 0; localStorage.setItem('paddlepad.token', 'tok'); localStorage.removeItem('paddlepad.token'); return went.slice() }
elapsed = 1000
tapped(true)
check('signing out soon after a tap starts the app again', signOut(), ['reload'])
tapped(false)
check('a token refused by itself at once, with no tap, does not', signOut(), [])
tapped(true)
startDemo(boot)
check('a token refused at once after that restart does not loop, tap or not', signOut(), [])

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
