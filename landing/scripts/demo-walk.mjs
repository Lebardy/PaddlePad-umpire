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
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
const held = [] // requests the walk is holding back (see hold)
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data)
  if (msg.id) { waiting.get(msg.id)?.(msg.result ?? msg); waiting.delete(msg.id) } else events.push(msg)
  if (msg.method === 'Fetch.requestPaused') held.push(msg.params.requestId)
  // A worker is watched like the page, so a request it makes is seen too.
  if (msg.method === 'Target.attachedToTarget') {
    const sessionId = msg.params.sessionId
    send('Network.enable', {}, sessionId).then(() => send('Runtime.runIfWaitingForDebugger', {}, sessionId))
  }
}
const send = (method, params = {}, sessionId) => new Promise((r) => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params, sessionId })) })
const js = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
  if (r.exceptionDetails) console.log('  JS ERROR', JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails).slice(0, 300))
  return r.result?.value
}
for (const domain of ['Page', 'Runtime', 'Network', 'Log']) await send(`${domain}.enable`)
await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true })
const size = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 })
const open = async (url, wait = 1500) => { await send('Page.navigate', { url }); await sleep(wait) }
const shot = async (file, params = {}) => writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', { format: 'png', ...params })).data, 'base64'))
// The app's files held back, to make a frame that does not draw; let go, they arrive late.
// The cache is off while held too, so a browser cannot serve the script from its own cache.
const hold = async (urlPattern = '*/demo/umpire/assets/*') => {
  await send('Fetch.enable', { patterns: [{ urlPattern, requestStage: 'Request' }] })
  await send('Network.setCacheDisabled', { cacheDisabled: true })
}
const letGo = async () => {
  await Promise.all(held.splice(0).map((requestId) => send('Fetch.continueRequest', { requestId })))
  await send('Fetch.disable')
  await send('Network.setCacheDisabled', { cacheDisabled: false })
}
const until = async (expression, ms = 8000) => {
  for (let t = 0; t < ms; t += 200) { if (await js(expression)) return true; await sleep(200) }
  return false
}

const F = `document.querySelector('.demo[data-demo=umpires] .demo-screen iframe:not([hidden])')`
const D = `${F}.contentDocument`
const READY = `!!document.querySelector('.demo[data-demo=umpires] .demo-screen.is-ready')`
const start = async () => {
  await until(`!!document.querySelector('.demo[data-demo=umpires] .demo-start')`)
  await js(`document.querySelector('.demo[data-demo=umpires] .demo-start').click()`)
  return until(READY, 20000)
}
const inside = (sel, text = '') => js(`(() => { const e = [...${D}.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.textContent.includes(${JSON.stringify(text)})); e?.click(); return !!e })()`)
// What the frame itself draws: every text and every button, as drawn.
const measure = () => js(`(() => {
  const root = document.querySelector('.demo[data-demo=umpires]')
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
const bar = (text) => js(`(() => { const e = [...document.querySelectorAll('.demo[data-demo=umpires] .demo-bar button')].find((x) => x.textContent.includes(${JSON.stringify(text)})); e?.click(); return !!e })()`)
const score = () => js(`[...${D}.querySelectorAll('.score-value')].map((e) => e.textContent).join('-')`)
const left = async (label, sel, text) => {
  await inside(sel, text)
  check(`${label}: says Not in this demo`, await until(`document.querySelector('.demo[data-demo=umpires] .demo-toast')?.textContent === 'Not in this demo'`, 3000))
  await sleep(2700)
}
const point = async (ending, who) => { await inside('.ending-btn', ending); await sleep(150); await inside('.who-picker button', who); await sleep(150) }

console.log('Umpire')
await size(1280, 900)
// Headless reloads its first page once after start-up: open, wait, open again.
await open(`${PAGE}/`, 4000)
await open(`${PAGE}/#umpires`, 2500)
check('nothing of the app is fetched before Try it', events.some((e) => e.method === 'Network.requestWillBeSent' && e.params.request.url.includes('/demo/')), false)

// The launch video is on See it only; on a phone or tablet See it shows both devices side by side, on one screen.
const watchShown = () => js(`!!document.querySelector('.watch')?.offsetParent`)
check('the launch video is under the demo tabs no more', [await watchShown(), (await open(`${PAGE}/#players`, 600), await watchShown()), (await open(`${PAGE}/#courts`, 600), await watchShown())], [false, false, false])
await open(`${PAGE}/#see-it`, 800)
check('and is on See it', await watchShown())
await js(`document.querySelector('.watch-play').click()`)
const LV = `document.querySelector('.watch video')`
// A script's click is no tap, so the browser may refuse to play it with sound; what it was given is what counts.
check('it is fetched whole and can jump', await until(`${LV}.currentSrc.startsWith('blob:') && ${LV}.seekable.length > 0 && ${LV}.seekable.end(0) > 20`, 15000))
await js(`(${LV}.muted = true, ${LV}.play())`) // muted, a browser plays it without a tap
await until(`!${LV}.paused`, 3000)
await js(`document.getElementById('tab-players').click()`)
check('leaving See it stops it', await until(`${LV}.paused`, 2000))
await open(`${PAGE}/#see-it`, 800)
for (const [w, h] of [[390, 844], [768, 1024]]) {
  await size(w, h)
  await sleep(600)
  check(`at ${w} px See it shows the tablet and the phone side by side, the story on one screen`, await js(`(() => {
    const t = document.querySelector('[data-screen=tablet]').getBoundingClientRect(), p = document.querySelector('[data-screen=phone]').getBoundingClientRect()
    return t.right <= p.left && t.top < p.bottom && p.top < t.bottom && document.querySelector('.story').getBoundingClientRect().height <= innerHeight
  })()`))
}
await size(1280, 900)
await open(`${PAGE}/#umpires`, 1500)
const from = Date.now()
check('Try it opens it', await start())
console.log(`       drawn after ${Date.now() - from} ms`)
const version = await js(`fetch('/demo/evening.json').then((r) => r.json()).then((j) => j.version)`)
const asked = (part) => events.filter((e) => e.method === 'Network.requestWillBeSent' && e.params.request.url.includes(part))
const sentWith = (part) => { const id = asked(part)[0]?.params.requestId; const more = events.find((e) => e.method === 'Network.requestWillBeSentExtraInfo' && e.params.requestId === id); return Object.entries(more?.params.headers ?? {}).find(([name]) => name.toLowerCase() === 'cache-control')?.[1] }
check('the sample is asked for anew each time, by the build’s own file name', [sentWith('/demo/evening.json'), asked(`/demo/evening-${version}.bin`).length], ['max-age=0', 1])
check('the frame carries the build’s version, so it comes from the same build', await js(`${F}.src.endsWith('&v=${version}')`))
await js(`${F}.contentWindow.confirm = () => true; ${F}.contentWindow.prompt = () => ''; 1`)
check('on a match at 7-5', await score(), '7-5')
await js(`document.querySelector('.demo[data-demo=umpires]').scrollIntoView()`)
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
const device = await js(`${F}.contentWindow.localStorage.getItem('paddlepad.deviceId')`)
await inside('.sign-out')
// Signed in again on the same evening: the finished match is still finished.
check('signing out starts it again, on the same evening', await until(`${D}?.querySelectorAll('.score-value').length === 2`) && await score(), '7-11')
check('on the same device: no “on another device” after signing out', [device, await js(`${F}.contentWindow.localStorage.getItem('paddlepad.deviceId')`)], ['"demo-0"', '"demo-0"'])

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
check('both stay open', await js(`document.querySelectorAll('.demo[data-demo=umpires] .demo-screen iframe').length`), 2)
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
await send('Network.setBlockedURLs', { urls: ['*/demo/evening*.bin'] })
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
await js(`document.querySelector('.demo[data-demo=umpires] .demo-start').click()`)
check('a failed download says so and to check the connection, with a way on', await until(`document.querySelector('.demo[data-demo=umpires] .demo-note')?.innerText.startsWith('Could not start. Check the connection.') && document.querySelectorAll('.demo[data-demo=umpires] .demo-note button').length === 2`))
await shot(join(outDir, 'umpire-could-not-start.png'))
await js(`[...document.querySelectorAll('.demo[data-demo=umpires] .demo-note button')].find((b) => b.textContent.includes('Watch')).click()`)
check('Watch the video opens See it, where the video is', await until(`location.hash === '#see-it' && !!document.querySelector('.watch')?.offsetParent && document.querySelector('.watch').getBoundingClientRect().top < innerHeight`, 3000))
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
await js(`document.querySelector('.demo[data-demo=umpires] .demo-start').click()`)
await until(`document.querySelectorAll('.demo[data-demo=umpires] .demo-note button').length === 2`)
await send('Network.setBlockedURLs', { urls: [] })
await js(`document.querySelector('.demo[data-demo=umpires] .demo-note button').click()`)
check('and Try again starts it', await until(READY, 20000))

// The server answers a sign-in with an error, once: the page's Worker is stood in for from here, never in the app.
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
await js(`(() => { const Real = window.Worker; window.failSignIn = true
  window.Worker = class extends Real { postMessage(data, ...rest) {
    if (window.failSignIn && data?.signIn) { window.failSignIn = false; setTimeout(() => this.onmessage({ data: { signedIn: data.signIn.id, error: 'Sample failure' } }), 50) } else super.postMessage(data, ...rest)
  } } })()`)
await js(`document.querySelector('.demo[data-demo=umpires] .demo-start').click()`)
check('a sign-in that fails says so, without blaming the connection, and keeps no session', await until(`document.querySelector('.demo[data-demo=umpires] .demo-note')?.innerText.startsWith('Could not start.')`) && await js(`[document.querySelector('.demo[data-demo=umpires] .demo-note').innerText.includes('connection'), document.querySelectorAll('.demo[data-demo=umpires] .demo-note button').length, Object.keys(window.paddlepadDemos.sessions).length]`), [false, 2, 0])
await shot(join(outDir, 'umpire-could-not-start-plain.png'))
await js(`document.querySelector('.demo[data-demo=umpires] .demo-note .btn.amber').click()`)
check('and Try again asks again', await until(READY, 20000))
events.length = 0

console.log('An iPhone')
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
await send('Emulation.setUserAgentOverride', { userAgent: IPHONE })
await size(390, 844)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 2500)
check('it gets a line and an icon, and no Try it', await js(`(() => { const n = [...document.querySelectorAll('.note')].find((e) => e.textContent.includes('Try the apps')); return [n?.textContent.trim(), !!n?.querySelector('svg'), !!document.querySelector('.demo[data-demo=umpires] .demo-start'), !!document.querySelector('.demo[data-demo=umpires]')] })()`), ['Try the apps on a laptop, tablet or Android phone.', true, false, false])
check('and fetches nothing of the demo, not even its picture', events.filter((e) => e.method === 'Network.requestWillBeSent' && /\/demo/.test(e.params.request.url)).map((e) => e.params.request.url), [])
check('nothing scrolls sideways', await js(`document.documentElement.scrollWidth - innerWidth <= 0`))
await js(`document.querySelector('.note').scrollIntoView({ block: 'center' })`)
await sleep(300)
await shot(join(outDir, 'iphone-line-390.png'))
await send('Emulation.setUserAgentOverride', { userAgent: '' })
events.length = 0

console.log('Starting, and a frame that does not draw')
for (const width of [320, 390]) {
  await size(width, 740)
  await open(`${PAGE}/`, 800)
  await open(`${PAGE}/#umpires`, 1800)
  await hold('*/demo/evening-*')
  await js(`document.querySelector('.demo[data-demo=umpires] .demo-start').click()`)
  check(`${width} px: it says what it will take, and fits`, await until(`document.querySelector('.demo[data-demo=umpires] .demo-note')?.innerText === 'Starting… 11 MB the first time'`) && await js(`(() => { const n = document.querySelector('.demo[data-demo=umpires] .demo-note'); const r = n.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && n.scrollWidth <= n.clientWidth + 1 })()`))
  await sleep(300)
  await shot(join(outDir, `umpire-starting-${width}.png`))
  await letGo()
  check(`${width} px: and then it draws`, await until(READY, 20000))
}
await size(1280, 900)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
await hold()
await js(`document.querySelector('.demo[data-demo=umpires] .demo-start').click()`)
const waited = Date.now()
await until(`!!document.querySelector('.demo[data-demo=umpires] .demo-screen iframe')`, 5000)
check('a frame that has not drawn is not given up on at 20 s', !await until(`document.querySelector('.demo[data-demo=umpires] .demo-note')?.innerText.includes('Could not start')`, 22000))
check('but is at 30 s, saying so plainly', await until(`document.querySelector('.demo[data-demo=umpires] .demo-note')?.innerText.startsWith('Could not start.')`, 12000) && await js(`document.querySelector('.demo[data-demo=umpires] .demo-note').innerText.includes('connection')`) === false)
console.log(`       given up after ${Date.now() - waited} ms`)
await shot(join(outDir, 'umpire-did-not-draw.png'))
await letGo()
check('if it draws late the error goes', await until(READY, 20000) && await js(`!document.querySelector('.demo[data-demo=umpires] .demo-note')`))
await bar('Reset')
await until(`!!document.querySelector('.demo[data-demo=umpires] .demo-screen iframe')`, 5000)
check('a second start in the same page does not say 11 MB again', await js(`document.querySelector('.demo[data-demo=umpires] .demo-note')?.innerText`), 'Starting…')
await until(READY, 20000)
await hold()
await bar('Reset')
await until(`!!document.querySelector('.demo[data-demo=umpires] .demo-screen iframe')`, 5000)
check('another frame that does not draw ends in the error again', await until(`document.querySelector('.demo[data-demo=umpires] .demo-note')?.innerText.startsWith('Could not start.')`, 34000))
await js(`window.first = ${F}; window.demos = window.paddlepadDemos; 1`)
await js(`document.querySelector('.demo[data-demo=umpires] .demo-note .btn.amber').click()`)
await sleep(500)
check('Try again loads that frame anew, on the same evening', await js(`[${F} !== window.first, window.paddlepadDemos === window.demos, document.querySelectorAll('.demo[data-demo=umpires] .demo-screen iframe').length, document.querySelector('.demo[data-demo=umpires] .demo-note')?.innerText]`), [true, true, 1, 'Starting…'])
await letGo()
check('and it draws', await until(READY, 20000) && await score(), '7-5')
events.length = 0

console.log('Sizes')
for (const [width, height, mode] of [[320, 640, 'full'], [390, 844, 'full'], [768, 1024, 'full'], [1024, 768, 'page'], [1440, 900, 'page']]) {
  await size(width, height)
  await open(`${PAGE}/`, 800)
  await open(`${PAGE}/#umpires`, 1800)
  if (width === 390 || width === 1440) {
    await until(`!!document.querySelector('.demo[data-demo=umpires] .demo-start')`)
    await sleep(300)
    await shot(join(outDir, `umpire-closed-${width}.png`))
  }
  const closed = await measure()
  await start()
  const got = await js(`(() => {
    const full = !!document.querySelector('.demo[data-demo=umpires] dialog:modal')
    const d = ${D}.documentElement
    const bar = document.querySelector('.demo[data-demo=umpires] .demo-bar')
    return { mode: full ? 'full' : 'page', page: Math.max(0, document.documentElement.scrollWidth - innerWidth), app: Math.max(0, d.scrollWidth - d.clientWidth), bar: Math.max(0, bar.scrollWidth - bar.clientWidth) }
  })()`)
  check(`${width} px: ${mode}, nothing scrolls sideways`, got, { mode, page: 0, app: 0, bar: 0 })
  check(`${width} px: the bar is at most two lines, its title one`, await js(`[...document.querySelectorAll('.demo[data-demo=umpires] .demo-bar')].filter((b) => b.offsetHeight).every((b) => b.offsetHeight < 140 && [...b.querySelectorAll('.demo-name')].every((n) => !n.offsetHeight || n.offsetHeight < 28))`))
  check(`${width} px: never drawn under 70%`, await js(`(() => { const t = ${F}.style.transform; return !t || Number(t.match(/[\\d.]+/)[0]) >= 0.7 })()`))
  if (mode === 'page') {
    await js(`${F}.scrollIntoView({ block: 'start' })`)
    await sleep(300)
    check(`${width} px: the Sample chip stays in view, in front, and the app is below the bar`, await js(`(() => {
      const chip = document.querySelector('.demo[data-demo=umpires] .demo-bar .sample-chip'); const r = chip.getBoundingClientRect()
      const bar = document.querySelector('.demo[data-demo=umpires] .demo-bar').getBoundingClientRect(); const top = document.querySelector('.topbar').getBoundingClientRect()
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
    check(`${width} px: Back closes it and focus returns to its button`, await until(`!document.querySelector('.demo[data-demo=umpires] dialog:modal') && document.activeElement.className === 'demo-start'`, 3000))
    if (width === 390) {
      await js(`document.querySelector('.demo[data-demo=umpires] .demo-start').click()`)
      check('going back in finds it as it was', await until(`!!document.querySelector('.demo[data-demo=umpires] dialog:modal')`, 3000) && await score(), '7-5')
      await js('history.back()')
      await sleep(400)
    }
  }
}
await size(390, 844)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
check('full screen again', await start() && await js(`!!document.querySelector('.demo[data-demo=umpires] dialog:modal')`))
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
check('Escape closes it', await until(`!document.querySelector('.demo[data-demo=umpires] dialog:modal')`, 3000))

writeFileSync(join(outDir, 'measure.json'), JSON.stringify(measured, null, 1))
for (const [width, m] of Object.entries(measured)) console.log(`       ${width} px: smallest text ${m.closed.fonts}/${m.opened.fonts} px, smallest button side ${m.closed.targets}/${m.opened.targets} px (closed/open)`)

console.log('Turned and left')
await size(390, 844)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
const length0 = await js('history.length')
await start()
check('opening full screen adds one step, and one Back closes it', await js('history.length') === Math.min(50, length0 + 1) && await js('history.back(), 1') && await until(`!document.querySelector('.demo[data-demo=umpires] dialog:modal') && location.hash === '#umpires'`, 3000))
await js(`document.querySelector('.demo[data-demo=umpires] .demo-start').click()`)
await until(`!!document.querySelector('.demo[data-demo=umpires] dialog:modal')`, 3000)
const page0 = await js('scrollY')
await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 195, y: 30, deltaX: 0, deltaY: 600 })
await sleep(500)
check('while full the page behind does not scroll, nor bounce', [await js('scrollY'), await js(`getComputedStyle(document.documentElement).overflow`), await js(`getComputedStyle(document.documentElement).overscrollBehavior`)], [page0, 'hidden', 'none'])
await Promise.all(['Escape', 'Escape'].map(() => send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })))
await sleep(1200)
check('two quick Escapes go back once and stay on the page', await js(`!document.querySelector('.demo[data-demo=umpires] dialog:modal') && location.pathname === '/' && location.hash === '#umpires'`))

// The browser may close a full-screen dialog by itself (a close request with no cancel); the step it pushed goes with it.
const closedByBrowser = async (label, want) => {
  const steps = await js('history.length')
  await js(`document.querySelector('.demo[data-demo=umpires] dialog:modal').close()`)
  check(`${label}: closed by the browser, it goes back as Back does, and Go back in has focus`, await until(`!document.querySelector('.demo[data-demo=umpires] dialog:modal') && location.hash === '#umpires' && document.activeElement.className === 'demo-start'`, 3000) && await js('history.length') === steps)
  await js(`document.querySelector('.demo[data-demo=umpires] .demo-start').click()`)
  await until(`!!document.querySelector('.demo[data-demo=umpires] dialog:modal')`, 3000); await sleep(500)
  check(`${label}: Go back in opens it as it was`, await score(), want)
}
await js(`document.querySelector('.demo[data-demo=umpires] .demo-start').click()`)
await until(`!!document.querySelector('.demo[data-demo=umpires] dialog:modal')`, 3000)
await closedByBrowser('pressed', '7-5')
await js('history.back()')
await until(`!document.querySelector('.demo[data-demo=umpires] dialog:modal')`, 3000)

await size(1024, 768)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
const length1 = await js('history.length')
check('on the page at 1024 wide', await start() && await js(`!document.querySelector('.demo[data-demo=umpires] dialog:modal')`))
await js(`${F}.contentWindow.confirm = () => true; ${F}.contentWindow.prompt = () => ''; ${F}.contentWindow.turned = 'same frame'; window.kept = ${F}; 1`)
await bar('Signal on')
await point('Into the net', 'Marisol Vergara')
await sleep(2600)
const taps = await score()
check('a point scored with the signal off', await js(`${D}.querySelector('.sync-pill')?.innerText`), 'Offline — 1 saved here')
await size(768, 1024)
check('turned upright it goes full screen', await until(`!!document.querySelector('.demo[data-demo=umpires] dialog:modal')`, 4000))
await sleep(500)
const turned = () => js(`(() => { const f = document.querySelector('.demo[data-demo=umpires] .demo-screen iframe:not([hidden])'); const r = f.getBoundingClientRect(); return { same: f === window.kept, alive: f.contentWindow.turned, pill: f.contentDocument.querySelector('.sync-pill')?.innerText, fits: r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1, steps: history.length } })()`)
check('with the same frame, its unsent tap and its score', [await turned(), await score()], [{ same: true, alive: 'same frame', pill: 'Offline — 1 saved here', fits: true, steps: Math.min(50, length1 + 1) }, taps]) // Chrome counts 50 steps at most
await shot(join(outDir, 'umpire-rotated-768.png'))
await size(1440, 900)
await sleep(600)
check('grown wide again it stays full screen, the same frame', [await js(`!!document.querySelector('.demo[data-demo=umpires] dialog:modal')`), (await turned()).same, await score()], [true, true, taps])
await closedByBrowser('turned', taps)
await js('history.back()')
check('one Back closes it', await until(`!document.querySelector('.demo[data-demo=umpires] dialog:modal') && location.hash === '#umpires'`, 3000))

console.log('When the server dies or is reset')
await size(1280, 900)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
await js(`(() => { const Real = window.Worker; window.workers = []; window.Worker = class extends Real { constructor(...a) { super(...a); window.workers.push(this) } } })()`)
check('started', await start())
await js(`window.workers[0].dispatchEvent(new ErrorEvent('error', { message: 'Sample crash' }))`)
check('a server that dies says so, and leaves nothing behind', await until(`document.querySelector('.demo[data-demo=umpires] .demo-note')?.innerText.includes('The demo stopped.')`, 3000) && await js(`window.paddlepadDemos === undefined`))
await shot(join(outDir, 'umpire-stopped.png'))
await js(`document.querySelector('.demo[data-demo=umpires] .demo-note .btn.amber').click()`)
await sleep(400)
check('Try again starts a new server and draws the app', await until(READY, 20000) && await js(`window.workers.length`) === 2 && await score(), '7-5')
await js(`${F}.contentWindow.confirm = () => true; 1`)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
await js(`document.querySelector('.demo[data-demo=umpires] .demo-start').click()`)
await until(`[...document.querySelectorAll('.demo[data-demo=umpires] .demo-bar button')].some((b) => b.textContent.includes('Reset'))`, 3000)
await bar('Reset')
check('Reset while it is still starting ends it, and one new demo draws', await until(READY, 20000) && await js(`document.querySelectorAll('.demo[data-demo=umpires] .demo-screen iframe').length`) === 1 && await js(`Object.keys(window.paddlepadDemos.sessions).length`) === 1 && await score(), '7-5')

console.log('Reset')
await size(390, 844)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1800)
await js(`(() => { const Real = window.Worker; window.workers = []; window.Worker = class extends Real { constructor(...a) { super(...a); window.workers.push(this) } } })()`)
check('full screen, started', await start())
await js(`${F}.contentWindow.confirm = () => true; 1`)
await point('Put-away', 'Lourdes Quiambao')
const resetButton = `[...document.querySelectorAll('.demo[data-demo=umpires] .demo-bar button')].find((x) => x.textContent.includes('Reset'))`
await js(`window.box = document.querySelector('.demo[data-demo=umpires] dialog'); window.shut = 0; window.box.addEventListener('close', () => window.shut++); window.steps = history.length; window.top0 = scrollY; window.resetButton = ${resetButton}; window.resetButton.focus(); window.resetButton.click(); 1`)
check('Reset in full screen: the dialog, the history step, the scroll and the focus stay as they were', await until(READY, 20000) && await js(`[document.querySelector('.demo[data-demo=umpires] dialog') === window.box, !!document.querySelector('.demo[data-demo=umpires] dialog:modal'), window.shut, history.length === window.steps, scrollY === window.top0, document.activeElement === window.resetButton]`), [true, true, 0, true, true, true])
check('and starts it anew', await score(), '7-5')
await js(`window.resetButton.click(); window.resetButton.click(); 1`)
await sleep(1500)
check('Reset twice quickly: one new demo, one session, and it draws', await until(READY, 20000) && await js(`[document.querySelectorAll('.demo[data-demo=umpires] .demo-screen iframe').length, Object.keys(window.paddlepadDemos.sessions).length, !!document.querySelector('.demo[data-demo=umpires] .demo-note')]`), [1, 1, false])
check('with a score of 7-5 again', await score(), '7-5')
await js(`window.resetButton.click(); window.workers.at(-2).dispatchEvent(new ErrorEvent('error', { message: 'Sample late crash' })); 1`)
await sleep(300)
check('Reset, then the old server dies: nothing is said, and the new one draws', await until(READY, 20000) && await js(`[!document.querySelector('.demo[data-demo=umpires] .demo-note'), !!window.paddlepadDemos]`), [true, true])
await js('history.back()')
await until(`!document.querySelector('.demo[data-demo=umpires] dialog:modal')`, 3000)

console.log('Keyboard')
await size(1280, 900)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 2000)
check('on the page again', await start())
const reachable = await js(`[...document.querySelectorAll('.demo[data-demo=umpires] .demo-bar button')].every((b) => b.tabIndex >= 0 && b.textContent.trim()) && document.querySelectorAll('.demo[data-demo=umpires] .demo-bar button').length === 7`)
check('every control has a name and can be reached', reachable)

console.log('Player')
// Scoped to the player demo; the umpire demo is on the same page.
const P = `document.querySelector('.demo[data-demo=players]')`
const PF = `${P}.querySelector('.demo-screen iframe:not([hidden])')`
const PD = `${PF}.contentDocument`
const pbar = (text) => js(`(() => { const e = [...${P}.querySelectorAll('.demo-bar button')].find((x) => x.textContent.includes(${JSON.stringify(text)})); e?.click(); return !!e })()`)
const drawnAs = (name) => until(`${P}.querySelector('.demo-screen.is-ready') && ${PD}?.getElementById('root')?.innerText.includes(${JSON.stringify(name.toUpperCase())})`, 20000)
const played = () => js(`Number(/(\\d+) matches/.exec(${PD}.getElementById('root').innerText)?.[1])`)
const [MARISOL, TEODORO] = ['Marisol Vergara', 'Teodoro Abrenica']
await size(1280, 900)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#players`, 1500)
await js(`${P}.querySelector('.demo-start').click()`)
check('the player app opens, signed in as Marisol, on Home', await drawnAs(MARISOL))
check('beside the tablet’s demo, a phone, on the page', await js(`[${P}.querySelector('.demo-device').classList.contains('phone'), !!${P}.querySelector('dialog:modal')]`), [true, false])
check('the bar: Sample, the three apps, Reset, both players, Tonight’s job', await js(`[...${P}.querySelectorAll('.demo-bar button, .demo-bar .sample-chip')].map((b) => b.textContent.trim())`), ['Sample', 'Player', 'Umpire', 'Courts', 'Reset', 'Player Marisol', 'Player Teodoro', 'Tonight’s job'])
check('her live match is being scored', await js(`${PD}.getElementById('root').innerText.includes('1 match being scored now')`))
const length2 = await js('history.length')
await js(`${PD}.querySelector('a[href="/matches"]').click()`)
check('moving inside the app', await until(`${PD}.getElementById('root').innerText.includes('PLAYED')`))
check('adds no step to the page’s history', await js('history.length'), length2)
await js(`${PF}.contentWindow.history.back()`)
check('and its own Back goes back inside it', await until(`${PF}.contentWindow.history.path === '/' && ${PD}.getElementById('root').innerText.includes('RECENT')`))
const before = await played()

// The app switch: score the live match to its end in the umpire app, and it is in her list.
check('the app switch goes to the umpire app', await pbar('Umpire') && await until(`location.hash === '#umpires' && !!document.querySelector('.demo[data-demo=umpires] .demo-screen.is-ready')`, 20000))
check('focus is on the Umpire app button, which was pressed', await until(`document.activeElement.closest('.demo-apps') && document.activeElement.textContent.trim() === 'Umpire' && document.activeElement.getAttribute('aria-pressed') === 'true'`, 2000))
check('on the page as the player app was', await js(`[!!document.querySelector('.demo[data-demo=umpires] dialog[open]'), !!document.querySelector('dialog:modal')]`), [true, false])
await until(`!!${D}.querySelector('.ending-btn')`)
for (let i = 0; i < 12 && await js(`!!${D}.querySelector('.ending-btn')`); i++) await point('Put-away', 'Lourdes Quiambao')
check('the umpire finishes it', await score(), '7-11')
check('and the switch goes back', await bar('Player') && await until(`location.hash === '#players'`))
check('where the match is in her list now', await until(`Number(/(\\d+) matches/.exec(${PD}.getElementById('root').innerText)?.[1]) === ${before + 1}`, 8000))
check('and nothing is being scored', await js(`${PD}.getElementById('root').innerText.includes('being scored now')`), false)

// The other player; a rival going to open play reaches Marisol's phone.
check('Teodoro opens as himself', await pbar('Player Teodoro') && await drawnAs(TEODORO))
check('his button says so, by more than colour', await js(`[...${P}.querySelectorAll('.demo-people button')].map((b) => b.getAttribute('aria-pressed'))`), ['false', 'true'])
const joined = await js(`(async () => {
  const f = ${PF}.contentWindow
  const api = (path, init = {}) => f.fetch('https://api.demo.invalid' + path, { ...init, headers: { Authorization: 'Bearer ' + f.localStorage.getItem('paddlepad.player.token'), 'Content-Type': 'application/json' } })
  const { openPlays } = await (await api('/player/open-plays')).json()
  const later = openPlays.find((o) => o.startsAt === '2026-12-05T12:30:00.000Z')
  return (await api('/player/open-plays/' + later.id + '/join', { method: 'POST', body: '{}' })).status
})()`)
check('he joins tonight’s 8:30 open play', joined, 200)
check('an alert comes for Marisol, as her phone would show it', await until(`${P}.querySelector('.demo-alert')?.innerText.includes('Teodoro Abrenica is going')`, 10000) && await js(`${P}.querySelector('.demo-alert').textContent.includes('Player Marisol')`))
await js(`${P}.querySelector('.demo-alert').click()`)
check('tapped, it opens her app on the place', await until(`[...${P}.querySelectorAll('.demo-people button')][0].getAttribute('aria-pressed') === 'true' && ${PD}.getElementById('root').innerText.includes('SAMPAGUITA PICKLE COURTS')`))
check('and goes', await js(`!!${P}.querySelector('.demo-alert')`), false)

// Every screen of the app opens, with no error drawn (the console is checked at the end).
const go = async (path) => {
  await js(`${PF}.contentWindow.postMessage({ go: ${JSON.stringify(path)} }, location.origin)`)
  return until(`${PF}.contentWindow.history.path === ${JSON.stringify(path)} && ${PD}.getElementById('root').innerText.length > 40 && !${PD}.querySelector('.error-state, .not-found, [class*="skeleton"]')`, 6000)
}
const firstLink = async (path, prefix) => { await go(path); return js(`${PD}.querySelector('a[href^="${prefix}"]')?.getAttribute('href') ?? null`) }
const screens = ['/', '/rating', '/rating/graph', '/matches', await firstLink('/matches', '/matches/'), '/people', await firstLink('/people', '/people/'), '/open-play', '/you', await firstLink('/people', '/places/'), '/leaderboard']
const opened = []
for (const path of screens) if (!path || !(await go(path))) opened.push(path)
check('every screen of the player app opens, with no error drawn', [screens.length, opened], [11, []])
await go('/')
check('the first screen does not offer to film', await js(`${PD}.getElementById('root').innerText.includes('Film my next match')`), false)

check('Tonight’s job says what it did', await pbar('Tonight’s job') && await until(`${P}.querySelector('.demo-toast')?.textContent === 'Ratings updated · prepared result'`, 5000))
await sleep(2700)
// Closing a profile takes a password and a confirmation in the app; the request it ends with is what is left out.
await js(`${PF}.contentWindow.fetch('https://api.demo.invalid/player/me', { method: 'DELETE', headers: { Authorization: 'Bearer ' + ${PF}.contentWindow.localStorage.getItem('paddlepad.player.token') } })`)
check('closing her profile says Not in this demo', await until(`${P}.querySelector('.demo-toast')?.textContent === 'Not in this demo'`, 3000))

// A phone: full screen, and the app switch keeps the one step Back closes.
await size(390, 844)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#players`, 1500)
await js(`${P}.querySelector('.demo-start').click()`)
check('390 px: full screen', await drawnAs(MARISOL) && await js(`!!${P}.querySelector('dialog:modal')`))
check('390 px: the bar fits, in two lines of icons', await js(`(() => { const b = ${P}.querySelector('.demo-bar'); return b.scrollWidth <= b.clientWidth && b.offsetHeight < 140 && [...b.querySelectorAll('button')].every((x) => x.offsetWidth >= 44 && x.offsetHeight >= 44) })()`))
check('390 px: the umpire app, also full screen', await pbar('Umpire') && await until(`!!document.querySelector('.demo[data-demo=umpires] dialog:modal') && !document.querySelector('.demo[data-demo=players] dialog:modal')`, 20000))
check('390 px: Back closes it, on the tab it is in', await bar('Back') && await until(`!document.querySelector('dialog:modal')`) && await js(`[location.hash, document.getElementById('umpires').hidden, history.state?.demo ?? null]`), ['#umpires', false, null])
// Back from full screen leaves the bar on the page; on a narrow page it stays to icons.
for (const width of [320, 390]) {
  await size(width, 700)
  await open(`${PAGE}/`, 800)
  await open(`${PAGE}/#players`, 1500)
  await js(`${P}.querySelector('.demo-start').click()`)
  await drawnAs(MARISOL)
  await js('history.back()')
  await until(`!document.querySelector('dialog:modal')`, 3000)
  await sleep(500)
  check(`${width} px: Back leaves the bar on the page, in icons, nothing scrolls sideways`, await js(`(() => { const b = ${P}.querySelector('.demo-bar'); return document.documentElement.scrollWidth <= innerWidth && b.scrollWidth <= b.clientWidth && b.querySelectorAll('button').length === 7 && [...b.querySelectorAll('button')].every((x) => x.offsetWidth >= 44 && x.offsetHeight >= 44) })()`))
}

// A fresh evening, Marisol's frame only: an alert for Teodoro, whose frame was never opened, opens his app on the place.
await size(1280, 900)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#players`, 1500)
await js(`${P}.querySelector('.demo-start').click()`)
await drawnAs(MARISOL)
const herJoin = await js(`(async () => {
  const f = ${PF}.contentWindow
  const api = (path, init = {}) => f.fetch('https://api.demo.invalid' + path, { ...init, headers: { Authorization: 'Bearer ' + f.localStorage.getItem('paddlepad.player.token'), 'Content-Type': 'application/json' } })
  const { openPlays } = await (await api('/player/open-plays')).json()
  const later = openPlays.find((o) => o.startsAt === '2026-12-05T12:30:00.000Z')
  return (await api('/player/open-plays/' + later.id + '/join', { method: 'POST', body: '{}' })).status
})()`)
check('she joins tonight’s 8:30 open play', herJoin, 200)
check('an alert comes for Teodoro, whose frame was never opened', await until(`${P}.querySelector('.demo-alert')?.textContent.includes('Player Teodoro')`, 10000))
await js(`${P}.querySelector('.demo-alert').click()`)
check('tapped, his app opens on the place, not on Home', await until(`[...${P}.querySelectorAll('.demo-people button')][1].getAttribute('aria-pressed') === 'true' && ${PF}?.contentDocument?.getElementById('root')?.innerText.includes('SAMPAGUITA PICKLE COURTS')`, 20000))

// Tonight's job changes the Rating screen: the level plate comes.
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#players`, 1500)
await js(`${P}.querySelector('.demo-start').click()`)
await drawnAs(MARISOL)
await go('/rating')
check('on the Rating screen there is no level yet', await js(`!!${PD}.querySelector('.level-plate')`), false)
await pbar('Tonight’s job')
check('Tonight’s job puts the level on the Rating screen', await until(`!!${PD}.querySelector('.level-plate')`, 15000))

console.log('Video')
// The sample film is on the match the committed evening names (the build being walked is made from it).
const evening = JSON.parse(readFileSync(new URL('../demo/evening/evening.json', import.meta.url), 'utf8'))
const filmed = evening.tables.matches.find((m) => m.id === evening.filmed.matchId)
const nameOf = (id) => evening.tables.players.find((x) => x.id === id).name
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#players`, 1500)
await js(`${P}.querySelector('.demo-start').click()`)
await drawnAs(MARISOL)
await go(`/matches/${filmed.id}`)
const PV = `${PD}.querySelector('video.match-video')`
check('her filmed match has the sample film, played from memory', await until(`${PV}?.dataset.demoSrc?.endsWith('/demo/film.mp4') && ${PV}.currentSrc.startsWith('blob:')`, 10000))
await js(`[...${PD}.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Point 3,')).click()`)
check('a point plays from its moment in the film', await until(`${PV}.readyState >= 2 && !${PV}.paused && ${PV}.currentTime > 10`, 10000))
const saved = join(profile, 'saved')
await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: saved, eventsEnabled: true })
await js(`[...${PD}.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Download highlights').click()`)
const downloaded = async () => { for (let t = 0; t < 15000; t += 200) { if (events.some((e) => e.method === 'Browser.downloadProgress' && e.params.state === 'completed')) return true; await sleep(200) } return false }
check('her highlights are cut from it, through the page, and saved', [await downloaded(), events.find((e) => e.method === 'Browser.downloadWillBegin')?.params.suggestedFilename.endsWith(' highlights.mp4')], [true, true])

await open(`${PAGE}/`, 800)
await open(`${PAGE}/#umpires`, 1500)
await start()
await inside('button', 'Back')
await until(`[...${D}.querySelectorAll('button')].some((b) => b.textContent.includes('← Sessions'))`)
await inside('button', '← Sessions')
await until(`!!${D}.querySelector('.session-item')`)
await inside('.session-item', evening.tables.sessions.find((x) => x.id === filmed.session_id).name)
const pairing = `${nameOf(filmed.team_a[0])} / ${nameOf(filmed.team_a[1])} vs ${nameOf(filmed.team_b[0])} / ${nameOf(filmed.team_b[1])}`
await until(`[...${D}.querySelectorAll('button')].some((b) => b.textContent.includes(${JSON.stringify(pairing)}))`)
await inside('button', pairing)
check('Benigno’s filmed match has it too', await until(`${D}.querySelector('video')?.dataset.demoSrc?.endsWith('/demo/film.mp4') && ${D}.querySelector('video').readyState >= 2`, 10000))
const stars = () => js(`[...${D}.querySelectorAll('button')].filter((b) => (b.getAttribute('aria-label') || b.textContent).trim() === 'Remove highlight').length`)
const starred = await stars()
await js(`[...${D}.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent).trim() === 'Highlight').click()`)
check('three rallies are starred, and he stars one more', [starred, await until(`[...${D}.querySelectorAll('button')].filter((b) => (b.getAttribute('aria-label') || b.textContent).trim() === 'Remove highlight').length === 4`)], [3, true])
await inside('button', '← Back')
await until(`[...${D}.querySelectorAll('button')].some((b) => b.textContent.includes('← Sessions'))`)
await inside('button', '← Sessions')
await until(`!!${D}.querySelector('.export-btn')`)
await inside('.export-btn', 'Camera')
check('the camera says it is not in this demo, on the screen and on the page', [await until(`${D}.getElementById('root').innerText.includes('NOT IN THIS DEMO')`), await until(`document.querySelector('.demo[data-demo=umpires] .demo-toast')?.textContent === 'Not in this demo'`)], [true, true])

// The admin demo on a laptop: the system owner, then the first place's manager.
const A = `document.querySelector('.demo[data-demo=courts]')`
const AF = `${A}.querySelector('.demo-screen iframe:not([hidden])')`
const AD = `${AF}.contentDocument`
const shows = (text) => `(${AD}?.getElementById('root')?.innerText ?? '').includes(${JSON.stringify(text)})`
const nav = (label) => js(`(() => { const a = [...${AD}.querySelectorAll('nav a')].find((a) => a.textContent.trim().toUpperCase() === ${JSON.stringify(label.toUpperCase())}); a?.click(); return !!a })()`)
const titled = (text) => `[...${AD}.querySelectorAll('main h1')].some((h) => h.textContent.trim() === ${JSON.stringify(text)})`
console.log('Courts')
await size(1440, 1000)
await open(`${PAGE}/`, 800)
await open(`${PAGE}/#courts`, 1500)
await js(`${A}.querySelector('.demo-start').click()`)
check('the admin demo opens as the owner, the manager second', [await js(`[...${A}.querySelectorAll('.demo-people button')].map((b) => b.textContent.trim())`)], [['Owner Estela', 'Manager Rosario']])
check('the admin demo opens on the owner’s overview, on every facility, with what is worth a look', await until(`!!${A}.querySelector('.demo-screen.is-ready') && ${shows('Estela Mangubat')} && ${shows('WORTH A LOOK')}`, 20000))
const facilitiesOpened = await nav('Facilities')
check('the logo shows on the Bayawak Paddle Hub row, sent through the page', [facilitiesOpened, await until(`${titled('Facilities')} && [...${AD}.querySelectorAll('tr, .card')].some((r) => r.textContent.includes('Bayawak Paddle Hub') && [...r.querySelectorAll('img')].some((i) => i.src.startsWith('blob:') && i.naturalWidth > 0))`)], [true, true])
for (const [page, title] of [['Managers', 'Managers'], ['Activity', 'Activity'], ['Overview', 'Overview']]) {
  const clicked = await nav(page)
  check(`the owner’s ${page} page opens`, [clicked, await until(`${titled(title)} && !${shows('There’s no page here')} && ${AD}.querySelector('main')?.innerText.length > 40`)], [true, true])
}
await nav('Managers')
await until(titled('Managers'))
const signOut = `${AD}.querySelector('button[aria-label="Sign out"]')`
check('the Sign out button is there on another page', await js(`!!${signOut}`))
await js(`${signOut}?.click()`)
check('signing out starts the owner’s site again, signed in, on its first page', await until(`!${titled('Managers')} && ${shows('Estela Mangubat')} && ${shows('WORTH A LOOK')}`, 15000))

await js(`[...${A}.querySelectorAll('.demo-people button')][1].click()`)
check('the manager is the second person, on her overview with what needs her', await until(`!!${A}.querySelector('.demo-screen.is-ready') && ${shows('Rosario Lacuesta')} && ${shows('NEEDS YOU')}`, 20000))
const fine = `${AD}.querySelectorAll('button[aria-label="Looks fine"]').length`
const flagged = await js(fine)
await js(`${AD}.querySelector('button[aria-label="Looks fine"]').click()`)
check('she marks a flagged match as fine, and it leaves her list', [flagged >= 2, await until(`${fine} === ${flagged - 1}`)], [true, true])
for (const [page, title] of [['Open play', 'Open play'], ['Players', 'Players'], ['Umpires', 'Umpires'], ['Facility', 'Sampaguita Pickle Courts'], ['Activity', 'Activity']]) {
  const clicked = await nav(page)
  check(`her ${page} page opens`, [clicked, await until(`${titled(title)} && !${shows('There’s no page here')} && !${AD}.querySelector('.skeleton, [aria-busy="true"]') && ${AD}.querySelector('main')?.innerText.length > 40`)], [true, true])
}
await js(`${AD}.querySelector('a[href="/account"]')?.click()`)
await until(shows('YOUR NAME'))
await js(`(() => { const f = ${AD}.querySelector('form'); const i = f.querySelector('input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Rosario L.'); i.dispatchEvent(new Event('input', { bubbles: true })); f.requestSubmit() })()`)
check('changing her own name is not in this demo, as the page says', await until(`${A}.querySelector('.demo-toast')?.textContent === 'Not in this demo'`))

// A person paused and then resumed comes back without Reset: a manager (by the owner), and an umpire (by the manager).
const who = JSON.parse(await js(`fetch('/demo/evening.json').then((r) => r.text())`)).people
const person = (i) => `[...${A}.querySelectorAll('.demo-people button')][${i}].click()`
const asAdmin = (path, body = {}) => js(`(async () => { const w = ${AD}.defaultView; const r = await w.fetch(${JSON.stringify(path)}, { method: 'POST', headers: { Authorization: 'Bearer ' + w.localStorage.getItem('paddlepad.admin.token'), 'Content-Type': 'application/json' }, body: JSON.stringify(${JSON.stringify(body)}) }); return r.status })()`)
const isShown = (name, extra = 'true') => until(`!!${A}.querySelector('.demo-screen.is-ready') && ${shows(name)} && ${extra}`, 20000)
const alertText = `(${A}.querySelector('.demo-note[role=alert]')?.innerText ?? '')`
await js(person(0))
check('the owner is back, to pause the manager', await isShown('Estela Mangubat'))
check('the owner pauses the manager', await asAdmin(`/admin/admins/${who.admin[1].id}/switch-off`), 200)
await js(person(1))
await isShown('Rosario Lacuesta')
await nav('Players')
check('her frame is refused on its next step; the page says it could not start, with Try again', await until(`${alertText}.includes('Could not start') && ${alertText}.toLowerCase().includes('try again')`, 15000))
await js(`${A}.querySelector('.demo-note .btn.amber').click()`)
await sleep(2000)
check('Try again while she is still paused says so again', await js(`${alertText}.includes('Could not start')`))
await js(person(0))
check('the owner resumes her', [await isShown('Estela Mangubat'), await asAdmin(`/admin/admins/${who.admin[1].id}/switch-on`)], [true, 200])
await js(person(1))
check('she is back, on her overview, without Reset', await isShown('Rosario Lacuesta', shows('NEEDS YOU')))
check('and no note is left over her screen', await js(`!${A}.querySelector('.demo-note[role=alert]')`))

const U = `document.querySelector('.demo[data-demo=umpires]')`
await js(`${A}.querySelector('.demo-apps button:nth-child(2)')?.click()`)
check('the app switch opens the umpire demo as Benigno', await until(`!!${U}.querySelector('.demo-screen.is-ready')`, 20000))
await js(`document.querySelector('.demo[data-demo=umpires] .demo-apps button:nth-child(3)')?.click()`)
check('and back to Courts, as Rosario', await until(`!!${A}.querySelector('.demo-screen.is-ready') && ${shows('Rosario Lacuesta')}`, 20000))
check('Rosario pauses the umpire Benigno', await asAdmin(`/admin/umpires/${who.umpire[0].id}/pause`, { reason: 'Away this week' }), 200)
await js(`${A}.querySelector('.demo-apps button:nth-child(2)')?.click()`)
await until(`!!${U}.querySelector('.demo-screen.is-ready')`, 20000)
await js(`(() => { const d = ${U}.querySelector('.demo-screen iframe:not([hidden])').contentDocument; (d.querySelector('.ending-btn') ?? d.querySelector('button'))?.click() })()`)
check('his frame is refused on a tap; the page says it could not start', await until(`(${U}.querySelector('.demo-note[role=alert]')?.innerText ?? '').includes('Could not start')`, 15000))
await js(`document.querySelector('.demo[data-demo=umpires] .demo-apps button:nth-child(3)')?.click()`)
await until(`!!${A}.querySelector('.demo-screen.is-ready') && ${shows('Rosario Lacuesta')}`, 20000)
check('Rosario resumes him', await asAdmin(`/admin/umpires/${who.umpire[0].id}/unpause`), 200)
await js(`${A}.querySelector('.demo-apps button:nth-child(2)')?.click()`)
check('Benigno is back on his match without Reset', await until(`!${U}.querySelector('.demo-note[role=alert]') && !!${U}.querySelector('.demo-screen.is-ready') && (${U}.querySelector('.demo-screen iframe:not([hidden])')?.contentDocument?.getElementById('root')?.innerText ?? '').includes('Benigno')`, 20000))

check('nothing stays on the visitor’s device, after the player demo too', await js(kept), [0, 0, 0, 0])

// Courts under 1024 px: its picture and a line, no Try it, and nothing of the demo fetched. The other demos are as before.
console.log('Courts on a small screen')
await size(390, 844)
await open(`${PAGE}/`, 800)
const beforeCourts = events.length
await open(`${PAGE}/#courts`, 2000)
const courts = `document.querySelector('.demo[data-demo=courts]')`
check('on a phone, Courts says it is made for a laptop or tablet, and has no Try it', [await js(`${courts}.querySelector('.demo-note')?.innerText.trim()`), await js(`${courts}.querySelectorAll('button.demo-start').length`)], ['Made for a laptop or tablet', 0])
check('its picture is still shown, and nothing of the demo was fetched', [await js(`!!${courts}.querySelector('.demo-start img')`), events.slice(beforeCourts).some((e) => e.method === 'Network.requestWillBeSent' && e.params.request.url.includes('/demo/'))], [true, false])
await size(1280, 900)
await sleep(600)
check('turned wide again, Try it is back', [await js(`${courts}.querySelectorAll('button.demo-start').length`), await js(`!!${courts}.querySelector('.demo-note')`)], [1, false])
await js(`${courts}.querySelector('button.demo-start').click()`)
await until(`!!${courts}.querySelector('.demo-screen.is-ready')`, 20000)
await size(800, 1000)
await sleep(800)
check('turned upright while open, the demo is put away and the line takes its place', [await js(`${courts}.querySelector('.demo-note')?.innerText.trim()`), await js(`!${courts}.querySelector('dialog[open]')`)], ['Made for a laptop or tablet', true])
await size(800, 1000)
await sleep(600)
check('a tablet held upright (800 px) gets the line too', await js(`${courts}.querySelector('.demo-note')?.innerText.trim()`), 'Made for a laptop or tablet')
await size(390, 844)
await open(`${PAGE}/#players`, 2000)
check('the player demo on a phone still has Try it', await js(`document.querySelectorAll('.demo[data-demo=players] button.demo-start').length`), 1)


const bad = events.filter((e) => (e.method === 'Runtime.exceptionThrown' && !/only runs inside the landing page/.test(JSON.stringify(e.params)))
  // A paused person's sign-in is refused, and the page says why in the console (the walk pauses people on purpose).
  || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error' && !/Your (access has ended|account is paused)/.test(JSON.stringify(e.params)))
  || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error' && !/connect-src|violates the following Content Security Policy/.test(e.params.entry.text)))
check('no errors in the console', bad.map((e) => JSON.stringify(e.params).slice(0, 160)), [])
await js(`new Worker(URL.createObjectURL(new Blob(["fetch('https://worker-probe.invalid/x').catch(() => {})"])))`)
await sleep(1000)
check('the walk sees a request made inside a worker', events.some((e) => e.method === 'Network.requestWillBeSent' && e.params.request.url.startsWith('https://worker-probe.invalid/')))
const outside = events.filter((e) => e.method === 'Network.requestWillBeSent').map((e) => e.params.request.url)
  .filter((u) => !u.startsWith(`${PAGE}/`) && !u.startsWith('https://worker-probe.invalid/') && !/^(data|blob|about):/.test(u) && !/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u))
check('no request to anywhere but the page and the fonts', [...new Set(outside)].slice(0, 5), [])

if (posters === '--posters') {
  for (const [tab, app] of [['umpires', 'umpire'], ['players', 'player'], ['courts', 'admin']]) {
    const frame = `document.querySelector('.demo[data-demo=${tab}] .demo-screen iframe:not([hidden])')`
    // The size first: the page must load wide, or the Courts demo (needs 1024 px) shows its line instead of Try it.
    await send('Emulation.setDeviceMetricsOverride', { width: 1152 + 48 + 24, height: 1000, deviceScaleFactor: 1, mobile: false })
    await open(`${PAGE}/`, 800)
    await open(`${PAGE}/#${tab}`, 1800)
    await sleep(500)
    await js(`document.querySelector('.demo[data-demo=${tab}] .demo-start').click()`)
    await until(`!!document.querySelector('.demo[data-demo=${tab}] .demo-screen.is-ready')`, 20000)
    await sleep(800)
    await js(`document.querySelector('.topbar').style.display = 'none'; ${frame}.scrollIntoView({ block: 'start' }); ${frame}.contentDocument.documentElement.style.scrollbarWidth = 'none'`)
    await sleep(500)
    // Inside the window, so the capture does not resize it (a 1 px window would put the Courts demo away).
    const box = await js(`(() => { const r = ${frame}.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height, scale: 1 } })()`)
    await shot(new URL(`../public/demo-${app}.webp`, import.meta.url).pathname, { format: 'webp', quality: 82, clip: box })
    console.log(`  wrote landing/public/demo-${app}.webp`)
  }
}

ws.close()
proc.kill()
await exited
rmSync(profile, { recursive: true, force: true })
console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
