#!/usr/bin/env node
// ============================================================
// The demos on a real address, used by a real (muted, headless) browser.
//
//   node landing/scripts/demo-walk.mjs <landing-url> <out-dir> [--posters]
//
// Pictures go to <out-dir>; --posters also writes landing/public/demo-*.webp.
// Not named check-*.mjs, so `pnpm test` skips it.
// ============================================================

import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [urlArg, outDir, posters] = process.argv.slice(2)
if (!outDir) { console.error('usage: demo-walk.mjs <landing-url> <out-dir> [--posters]'); process.exit(2) }
const PAGE = urlArg.replace(/\/$/, '')
mkdirSync(outDir, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let pass = 0
let fail = 0
function check(label, got, want = true) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (ok) pass += 1
  else fail += 1
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `  (got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)})`}`)
}

const profile = mkdtempSync(join(tmpdir(), 'demo-walk-'))
const proc = spawn('/usr/bin/helium-browser', ['--headless=new', '--mute-audio', '--remote-debugging-port=9377', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' })
const exited = new Promise((r) => proc.on('exit', r))
let target
for (let i = 0; i < 60 && !target; i++) {
  await sleep(250)
  try { target = (await (await fetch('http://127.0.0.1:9377/json')).json()).find((t) => t.type === 'page') } catch { /* not up yet */ }
}
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let seq = 0
const waiting = new Map()
const events = []
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data)
  if (msg.id) { waiting.get(msg.id)?.(msg.result ?? msg); waiting.delete(msg.id) } else events.push(msg)
}
const send = (method, params = {}) => new Promise((r) => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
const js = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
  if (r.exceptionDetails) console.log('  JS ERROR', JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails).slice(0, 300))
  return r.result?.value
}
for (const domain of ['Page', 'Runtime', 'Network', 'Log']) await send(`${domain}.enable`)
const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 })
const open = async (url, wait = 1500) => { await send('Page.navigate', { url }); await sleep(wait) }
const shot = async (file, params = {}) => writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', { format: 'png', ...params })).data, 'base64'))
const until = async (expression, ms = 8000) => {
  for (let t = 0; t < ms; t += 200) { if (await js(expression)) return true; await sleep(200) }
  return false
}

const F = `document.querySelector('.demo-screen iframe:not([hidden])')`
const D = `${F}.contentDocument`
const READY = `!!document.querySelector('.demo-screen.is-ready')`
const start = async () => {
  await until(`!!document.querySelector('.demo-start')`)
  await js(`document.querySelector('.demo-start').click()`)
  return until(READY, 20000)
}
const inside = (sel, text = '') => js(`(() => { const e = [...${D}.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.textContent.includes(${JSON.stringify(text)})); e?.click(); return !!e })()`)
// What the frame itself draws: every text and every button, as drawn.
const measure = () => js(`(() => {
  const root = document.querySelector('.demo')
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && el.getClientRects().length > 0 }
  const fonts = []
  for (const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); w.nextNode();) {
    const el = w.currentNode.parentElement
    if (w.currentNode.textContent.trim() && seen(el)) fonts.push([w.currentNode.textContent.trim().slice(0, 24), parseFloat(getComputedStyle(el).fontSize)])
  }
  const targets = [...root.querySelectorAll('button')].filter(seen).map((b) => { const r = b.getBoundingClientRect(); return [b.textContent.trim() || b.getAttribute('aria-label'), Math.round(r.width), Math.round(r.height)] })
  return { fonts: Math.min(...fonts.map((f) => f[1])), texts: fonts.length, targets: Math.min(...targets.flatMap((t) => [t[1], t[2]])), count: targets.length, small: fonts.filter((f) => f[1] < 14).concat(targets.filter((t) => t[1] < 44 || t[2] < 44)) }
})()`)
const measured = {}
const bar = (text) => js(`(() => { const e = [...document.querySelectorAll('.demo-bar button')].find((x) => x.textContent.includes(${JSON.stringify(text)})); e?.click(); return !!e })()`)
const score = () => js(`[...${D}.querySelectorAll('.score-value')].map((e) => e.textContent).join('-')`)
const left = async (label, sel, text) => {
  await inside(sel, text)
  check(`${label}: says Not in this demo`, await until(`document.querySelector('.demo-toast')?.textContent === 'Not in this demo'`, 3000))
  await sleep(2700)
}
const point = async (ending, who) => { await inside('.ending-btn', ending); await sleep(150); await inside('.who-picker button', who); await sleep(150) }

console.log('Umpire')
await size(1280, 900)
// Headless reloads its first page once after start-up: open, wait, open again.
await open(`${PAGE}/`, 4000)
await open(`${PAGE}/#umpires`, 2500)
check('nothing of the app is fetched before Try it', events.some((e) => e.method === 'Network.requestWillBeSent' && e.params.request.url.includes('/demo/')), false)
const from = Date.now()
check('Try it opens it', await start())
console.log(`       drawn after ${Date.now() - from} ms`)
await js(`${F}.contentWindow.confirm = () => true; ${F}.contentWindow.prompt = () => ''; 1`)
check('on a match at 7-5', await score(), '7-5')
await js(`document.querySelector('.demo').scrollIntoView()`)
await sleep(400)
await shot(join(outDir, 'umpire-page.png'))
await point('Put-away', 'Lourdes Quiambao')
check('a point', await score(), '7-6')
await inside('button.undo')
await sleep(200)
check('undone', await score(), '7-5')
await bar('Signal on')
await point('Into the net', 'Marisol Vergara')
await sleep(2600)
check('signal off: the app says offline and keeps the tap', await js(`${D}.querySelector('.sync-pill')?.innerText`), 'Offline — 1 saved here')
for (let i = 0; i < 12 && await js(`!!${D}.querySelector('.ending-btn')`); i++) await point('Put-away', 'Lourdes Quiambao')
check('a whole match scored with the signal off', await score(), '7-11')
await bar('Signal off')
check('signal on: nothing left waiting', await until(`!${D}.querySelector('.sync-pill')`, 8000))
await inside('.back-link')
await sleep(600)
check('its session lists it as final', await js(`${D}.querySelector('.match-item').textContent.includes('Final')`))
await inside('.share-code', 'Code')
check('a real code and its QR', await until(`!!${D}.querySelector('.code-card .qr-wrap') && /[A-Z0-9]{4}/.test(${D}.querySelector('.code-large').innerText)`, 4000))
await inside('.new-match-btn')
await sleep(500)
check('match setup opens', await js(`${D}.querySelector('main').innerText.length > 50`))
await inside('.back-link')
await inside('.back-link')
await sleep(500)
check('home lists sessions', await js(`${D}.querySelectorAll('.session-item').length >= 3`))
await inside('.export-btn', 'Players')
await sleep(400)
check('players opens', await js(`!!${D}.querySelector('main input')`))
await inside('.back-link')
await inside('.help-btn')
await sleep(400)
check('the guide opens', await js(`${D}.querySelector('main').innerText.length > 200`))
await inside('.account-btn')
await sleep(400)
check('the account opens', await js(`${D}.querySelector('main').innerText.includes('Sampaguita Pickle Courts')`))
await inside('.link-btn', 'Change')
await sleep(300)
await js(`(() => { const i = ${D}.querySelector('.account-form input'); Object.getOwnPropertyDescriptor(${F}.contentWindow.HTMLInputElement.prototype, 'value').set.call(i, 'Another Name'); i.dispatchEvent(new (${F}.contentWindow.Event)('input', { bubbles: true })) })()`)
await left('changing the account', '.account-form button[type=submit]', '')
await inside('.sign-out')
// Signed in again on the same evening: the finished match is still finished.
check('signing out starts it again, on the same evening', await until(`${D}?.querySelectorAll('.score-value').length === 2`) && await score(), '7-11')

console.log('Two umpires')
await bar('Reset')
check('Reset starts it again', await until(READY, 20000) && await score(), '7-5')
await js(`${F}.contentWindow.confirm = () => true; 1`)
await inside('.match-controls button', 'Scorekeeper')
check('the other umpire can be picked as scorekeeper', await until(`!!${D}.querySelector('.scorekeeper-picker li button')`, 4000) && await js(`${D}.querySelector('.scorekeeper-picker li button').innerText.trim()`), 'Cecilia Datu')
await inside('.scorekeeper-picker li button', 'Cecilia')
await bar('Cecilia')
check('she opens on Home', await until(READY, 15000) && await until(`!!${D}.querySelector('.new-session')`))
check('she is asked to score it', await until(`!!${D}.querySelector('.scorekeeper-card')`, 9000))
await inside('.scorekeeper-card button', 'Start')
check('and takes over at 7-5', await until(`${D}.querySelectorAll('.score-value').length === 2`, 6000) && await score(), '7-5')
await point('Put-away', 'Lourdes Quiambao')
check('her point', await score(), '7-6')
await bar('Benigno')
check('he sees it, on his own screen', await until(`(() => { const said = ${D}.body.innerText.split('\\n').join(' '); return said.includes('Cecilia Datu scoring') && said.includes('Nestor Pacheco 6') })()`, 9000))
await bar('Cecilia')
check('both stay open', await js(`document.querySelectorAll('.demo-screen iframe').length`), 2)
await js(`document.querySelector('#tab-courts').click()`)
await sleep(400)
await js(`document.querySelector('#tab-umpires').click()`)
await sleep(400)
check('another tab and back: still there, still 7-6', await score(), '7-6')

const kept = `(async () => [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length, (await navigator.serviceWorker.getRegistrations()).length])()`
check('nothing stays on the visitor’s device', await js(kept), [0, 0, 0, 0])
check('the app cannot reach out even by its own hand', await js(`new Promise((r) => { const x = new (${F}.contentWindow.XMLHttpRequest)(); x.onerror = () => r('blocked'); x.onload = () => r('reached'); x.open('GET', '/favicon.svg'); x.send() })`), 'blocked')

console.log('Addresses')
await open(`${PAGE}/demo/umpire/`, 2500)
check('a demo opened by itself goes to its tab', await js('location.pathname + location.hash'), '/#umpires')
await open(`${PAGE}/demo/umpire/inner/page`, 2500)
check('so does an inner page', await js('location.pathname + location.hash'), '/#umpires')
await open(`${PAGE}/demo/none`, 2000)
check('a demo that does not exist opens the page', await js('location.pathname'), '/')

console.log('When it cannot start')
await size(390, 844)
await send('Network.setBlockedURLs', { urls: ['*/demo/evening.bin'] })
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
await js(`document.querySelector('.demo-start').click()`)
check('it says so, with a way on', await until(`document.querySelector('.demo-note')?.innerText.includes('Could not start') && document.querySelectorAll('.demo-note button').length === 2`))
await shot(join(outDir, 'umpire-could-not-start.png'))
await send('Network.setBlockedURLs', { urls: [] })
await js(`document.querySelector('.demo-note button').click()`)
check('and Try again starts it', await until(READY, 20000))

// The server answers a sign-in with an error, once: the page's Worker is stood in for from here, never in the app.
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
await js(`(() => { const Real = window.Worker; window.failSignIn = true
  window.Worker = class extends Real { postMessage(data, ...rest) {
    if (window.failSignIn && data?.signIn) { window.failSignIn = false; setTimeout(() => this.onmessage({ data: { signedIn: data.signIn.id, error: 'Sample failure' } }), 50) } else super.postMessage(data, ...rest)
  } } })()`)
await js(`document.querySelector('.demo-start').click()`)
check('a sign-in that fails says so, and keeps no session', await until(`document.querySelector('.demo-note')?.innerText.includes('Could not start')`) && await js(`Object.keys(window.paddlepadDemos.sessions).length`), 0)
await js(`document.querySelector('.demo-note .btn.amber').click()`)
check('and Try again asks again', await until(READY, 20000))
events.length = 0

console.log('Sizes')
for (const [width, height, mode] of [[320, 640, 'full'], [390, 844, 'full'], [768, 1024, 'full'], [1024, 768, 'page'], [1440, 900, 'page']]) {
  await size(width, height)
  await open(`${PAGE}/`, 800)
  await open(`${PAGE}/#umpires`, 1800)
  if (width === 390 || width === 1440) {
    await until(`!!document.querySelector('.demo-start')`)
    await sleep(300)
    await shot(join(outDir, `umpire-closed-${width}.png`))
  }
  const closed = await measure()
  await start()
  const got = await js(`(() => {
    const full = !!document.querySelector('dialog:modal')
    const d = ${D}.documentElement
    const bar = document.querySelector('.demo-bar')
    return { mode: full ? 'full' : 'page', page: Math.max(0, document.documentElement.scrollWidth - innerWidth), app: Math.max(0, d.scrollWidth - d.clientWidth), bar: Math.max(0, bar.scrollWidth - bar.clientWidth) }
  })()`)
  check(`${width} px: ${mode}, nothing scrolls sideways`, got, { mode, page: 0, app: 0, bar: 0 })
  check(`${width} px: the bar is one line, its title too`, await js(`[...document.querySelectorAll('.demo-bar')].filter((b) => b.offsetHeight).every((b) => b.offsetHeight < 80 && [...b.querySelectorAll('.demo-name')].every((n) => !n.offsetHeight || n.offsetHeight < 28))`))
  check(`${width} px: never drawn under 70%`, await js(`(() => { const t = ${F}.style.transform; return !t || Number(t.match(/[\\d.]+/)[0]) >= 0.7 })()`))
  if (mode === 'page') {
    await js(`${F}.scrollIntoView({ block: 'start' })`)
    await sleep(300)
    check(`${width} px: the Sample chip stays in view, in front, and the app is below the bar`, await js(`(() => {
      const chip = document.querySelector('.demo-bar .sample-chip'); const r = chip.getBoundingClientRect()
      const bar = document.querySelector('.demo-bar').getBoundingClientRect(); const top = document.querySelector('.topbar').getBoundingClientRect()
      return r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === chip && Math.abs(bar.top - top.bottom) < 1 && ${F}.getBoundingClientRect().top >= bar.bottom - 1
    })()`))
    if (width === 1024) await shot(join(outDir, 'umpire-page-bar-1024.png'))
  }
  await sleep(300)
  await shot(join(outDir, `umpire-${width}.png`))
  const opened = await measure()
  measured[width] = { closed, opened }
  check(`${width} px: no text under 14 px and every button at least 44 px, closed and open`, [closed.small, opened.small], [[], []])
  if (mode === 'full') {
    await js('history.back()')
    check(`${width} px: Back closes it and focus returns to its button`, await until(`!document.querySelector('dialog:modal') && document.activeElement.className === 'demo-start'`, 3000))
    if (width === 390) {
      await js(`document.querySelector('.demo-start').click()`)
      check('going back in finds it as it was', await until(`!!document.querySelector('dialog:modal')`, 3000) && await score(), '7-5')
      await js('history.back()')
      await sleep(400)
    }
  }
}
await size(390, 844)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
check('full screen again', await start() && await js(`!!document.querySelector('dialog:modal')`))
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
check('Escape closes it', await until(`!document.querySelector('dialog:modal')`, 3000))

writeFileSync(join(outDir, 'measure.json'), JSON.stringify(measured, null, 1))
for (const [width, m] of Object.entries(measured)) console.log(`       ${width} px: smallest text ${m.closed.fonts}/${m.opened.fonts} px, smallest button side ${m.closed.targets}/${m.opened.targets} px (closed/open)`)

console.log('Turned and left')
await size(390, 844)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
const length0 = await js('history.length')
await start()
check('opening full screen adds one step, and one Back closes it', await js('history.length') === length0 + 1 && await js('history.back(), 1') && await until(`!document.querySelector('dialog:modal') && location.hash === '#umpires'`, 3000))
await js(`document.querySelector('.demo-start').click()`)
await until(`!!document.querySelector('dialog:modal')`, 3000)
const page0 = await js('scrollY')
await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 195, y: 30, deltaX: 0, deltaY: 600 })
await sleep(500)
check('while full the page behind does not scroll', [await js('scrollY'), await js(`getComputedStyle(document.documentElement).overflow`)], [page0, 'hidden'])
await Promise.all(['Escape', 'Escape'].map(() => send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })))
await sleep(1200)
check('two quick Escapes go back once and stay on the page', await js(`!document.querySelector('dialog:modal') && location.pathname === '/' && location.hash === '#umpires'`))

// The browser may close a full-screen dialog by itself (a close request with no cancel); the step it pushed goes with it.
const closedByBrowser = async (label, want) => {
  const steps = await js('history.length')
  await js(`document.querySelector('dialog:modal').close()`)
  check(`${label}: closed by the browser, it goes back as Back does, and Go back in has focus`, await until(`!document.querySelector('dialog:modal') && location.hash === '#umpires' && document.activeElement.className === 'demo-start'`, 3000) && await js('history.length') === steps)
  await js(`document.querySelector('.demo-start').click()`)
  await until(`!!document.querySelector('dialog:modal')`, 3000); await sleep(500)
  check(`${label}: Go back in opens it as it was`, await score(), want)
}
await js(`document.querySelector('.demo-start').click()`)
await until(`!!document.querySelector('dialog:modal')`, 3000)
await closedByBrowser('pressed', '7-5')
await js('history.back()')
await until(`!document.querySelector('dialog:modal')`, 3000)

await size(1024, 768)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
const length1 = await js('history.length')
check('on the page at 1024 wide', await start() && await js(`!document.querySelector('dialog:modal')`))
await js(`${F}.contentWindow.confirm = () => true; ${F}.contentWindow.prompt = () => ''; ${F}.contentWindow.turned = 'same frame'; window.kept = ${F}; 1`)
await bar('Signal on')
await point('Into the net', 'Marisol Vergara')
await sleep(2600)
const taps = await score()
check('a point scored with the signal off', await js(`${D}.querySelector('.sync-pill')?.innerText`), 'Offline — 1 saved here')
await size(768, 1024)
check('turned upright it goes full screen', await until(`!!document.querySelector('dialog:modal')`, 4000))
await sleep(500)
const turned = () => js(`(() => { const f = document.querySelector('.demo-screen iframe:not([hidden])'); const r = f.getBoundingClientRect(); return { same: f === window.kept, alive: f.contentWindow.turned, pill: f.contentDocument.querySelector('.sync-pill')?.innerText, fits: r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, steps: history.length } })()`)
check('with the same frame, its unsent tap and its score', [await turned(), await score()], [{ same: true, alive: 'same frame', pill: 'Offline — 1 saved here', fits: true, steps: length1 + 1 }, taps])
await shot(join(outDir, 'umpire-rotated-768.png'))
await size(1440, 900)
await sleep(600)
check('grown wide again it stays full screen, the same frame', [await js(`!!document.querySelector('dialog:modal')`), (await turned()).same, await score()], [true, true, taps])
await closedByBrowser('turned', taps)
await js('history.back()')
check('one Back closes it', await until(`!document.querySelector('dialog:modal') && location.hash === '#umpires'`, 3000))

console.log('When the server dies or is reset')
await size(1280, 900)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
await js(`(() => { const Real = window.Worker; window.workers = []; window.Worker = class extends Real { constructor(...a) { super(...a); window.workers.push(this) } } })()`)
check('started', await start())
await js(`window.workers[0].dispatchEvent(new ErrorEvent('error', { message: 'Sample crash' }))`)
check('a server that dies says so, and leaves nothing behind', await until(`document.querySelector('.demo-note')?.innerText.includes('The demo stopped.')`, 3000) && await js(`window.paddlepadDemos === undefined`))
await shot(join(outDir, 'umpire-stopped.png'))
await js(`document.querySelector('.demo-note .btn.amber').click()`)
await sleep(400)
check('Try again starts a new server and draws the app', await until(READY, 20000) && await js(`window.workers.length`) === 2 && await score(), '7-5')
await js(`${F}.contentWindow.confirm = () => true; 1`)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
await js(`document.querySelector('.demo-start').click()`)
await until(`[...document.querySelectorAll('.demo-bar button')].some((b) => b.textContent.includes('Reset'))`, 3000)
await bar('Reset')
check('Reset while it is still starting ends it, and one new demo draws', await until(READY, 20000) && await js(`document.querySelectorAll('.demo-screen iframe').length`) === 1 && await js(`Object.keys(window.paddlepadDemos.sessions).length`) === 1 && await score(), '7-5')

console.log('Keyboard')
await size(1280, 900)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 2000)
check('on the page again', await start())
const reachable = await js(`[...document.querySelectorAll('.demo-bar button')].every((b) => b.tabIndex >= 0 && b.textContent.trim()) && document.querySelectorAll('.demo-bar button').length === 4`)
check('every control has a name and can be reached', reachable)

const bad = events.filter((e) => (e.method === 'Runtime.exceptionThrown' && !/only runs inside the landing page/.test(JSON.stringify(e.params)))
  || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
  || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/connect-src|violates the following Content Security Policy/.test(e.params.entry.text)))
check('no errors in the console', bad.map((e) => JSON.stringify(e.params).slice(0, 160)), [])
const outside = events.filter((e) => e.method === 'Network.requestWillBeSent').map((e) => e.params.request.url)
  .filter((u) => !u.startsWith(`${PAGE}/`) && !/^(data|blob|about):/.test(u) && !/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u))
check('no request to anywhere but the page and the fonts', [...new Set(outside)].slice(0, 5), [])

if (posters === '--posters') {
  await open(`${PAGE}/`, 800)
  await open(`${PAGE}/#umpires`, 1800)
  await send('Emulation.setDeviceMetricsOverride', { width: 1152 + 48 + 24, height: 1000, deviceScaleFactor: 1, mobile: false })
  await sleep(500)
  await start()
  await js(`document.querySelector('.topbar').style.display = 'none'; ${F}.scrollIntoView({ block: 'start' }); ${F}.contentDocument.documentElement.style.scrollbarWidth = 'none'`)
  await sleep(500)
  const box = await js(`(() => { const r = ${F}.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height, scale: 1 } })()`)
  await shot(new URL('../public/demo-umpire.webp', import.meta.url).pathname, { format: 'webp', quality: 82, clip: box })
  console.log('  wrote landing/public/demo-umpire.webp')
}

ws.close()
proc.kill()
await exited
rmSync(profile, { recursive: true, force: true })
console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
