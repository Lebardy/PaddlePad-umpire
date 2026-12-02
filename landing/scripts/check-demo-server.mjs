#!/usr/bin/env node
// ============================================================
// The demos' server as the worker runs it, on the sample evening: its
// answers have the shape the real api gave on Postgres 18 (recorded on
// 2026-12-01), and what one umpire does the other sees.
//
//   node landing/scripts/check-demo-server.mjs
// ============================================================

import '../demo/server/hooks.mjs'
import { readFileSync } from 'node:fs'
import { setClock } from '../demo/clock.js'
import { writeTables } from '../demo/evening/tables.mjs'
import { openDatabase } from '../demo/server/pg.js'
import { deriveMatchState } from '../../server/src/pickleball.js'
const say = console.log
let pass = 0
let fail = 0
function check(label, actual, expected = true) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) pass += 1
  else fail += 1
  say(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n       expected ${JSON.stringify(expected)}\n       got      ${JSON.stringify(actual)}`}`)
}
const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
const evening = JSON.parse(read('../demo/evening/evening.json'))
Object.assign(process.env, { DATABASE_URL: 'postgres://localhost/demo', JWT_SECRET: 'x'.repeat(40), DANGEROUSLY_DISABLE_RATE_LIMITS: '1', ADMIN_ORIGIN: 'http://localhost' })
// The server logs every request, and one bad id below on purpose.
console.log = console.warn = console.error = () => {}

// The image build.mjs makes, made here.
setClock({ at: Date.parse(evening.at), began: Date.now() })
const maker = await openDatabase()
await maker.exec(read('../../server/schema.sql'))
await writeTables(maker, evening.tables)
const image = await maker.dumpDataDir('gzip')
await maker.close()
const { answer, inTurn, signIn, start } = await import('../demo/server/api.js')
const db = await start(image)
const [first, second] = await Promise.all(evening.umpire.people.map((person) => signIn('umpire', person)))
const ask = async (who, line, body) => { const [method, url] = line.split(' '); return answer({ method, url, body, token: who.token }) }
const get = async (who, url) => (await ask(who, `GET ${url}`)).body

check('both umpires are signed in', [first.me.umpire.name, second.me.umpire.name], ['Benigno Salonga', 'Cecilia Datu'])
check('the database is on the demo’s evening', (await db.query('SELECT now() AS n')).rows[0].n.toISOString().slice(0, 15), '2026-12-05T10:4')

// Shapes.
const kind = (v) => v === null ? 'null' : Array.isArray(v) ? 'list' : typeof v === 'string' ? (/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) ? 'time' : /^[0-9a-f]{8}-/.test(v) ? 'id' : 'text') : typeof v
const shapes = {}
const walk = (path, v) => { const k = kind(v); (shapes[path] ??= new Set()).add(k); if (k === 'list') v.forEach((x) => walk(`${path}[]`, x)); else if (k === 'object') for (const [n, x] of Object.entries(v)) walk(`${path}.${n}`, x) }
const view = evening.umpire.view
for (const [line, body] of [
  ['/auth/me', await get(first, '/auth/me')], ['/players', await get(first, '/players')], ['/open-plays/today', await get(first, '/open-plays/today')], ['/sessions', await get(first, '/sessions')],
  ['/sessions/:id', await get(first, `/sessions/${view.sessionId}`)], ['/matches/session/:id', await get(first, `/matches/session/${view.sessionId}`)], ['/matches/:id', await get(first, `/matches/${view.matchId}`)],
]) walk(`GET ${line}`, body)
const real = JSON.parse(read('./shapes-postgres18.json'))
const known = Object.keys(real).filter((path) => !path.includes('.null'))
check('every field the real api gave is here', known.filter((path) => !shapes[path] && real[path].join() !== 'null'), [])
check('and is the same kind of thing', known.filter((path) => shapes[path] && [...shapes[path]].some((k) => k !== 'null' && !real[path].includes(k) && real[path].join() !== 'null')), [])
check('and nothing is here that it did not give', Object.keys(shapes).filter((path) => !real[path]), [])

// Scoring.
const live = async (who = first) => (await get(who, `/matches/${view.matchId}`)).match
const score = (m) => deriveMatchState(m).score
let m = await live()
check('the match is at 7-5', score(m), { A: 7, B: 5 })
check('nobody holds it', m.scoringDevice, null)
check('team B is serving', deriveMatchState(m).servingTeam, 'B')
const log = m.events.map((e, seq) => ({ ...e, seq }))
const point = (n) => ({ id: crypto.randomUUID(), seq: log.length + n, type: 'rally', at: Date.now(), actingPlayerId: m.teamB[0], outcome: 'winner', zone: 'open', detail: 'putaway' })
const put = (who, events) => ask(who, `PUT /matches/${view.matchId}/log`, { deviceId: 'd1', events, endedEarly: false })
check('a point is saved', (await put(first, [...log, point(0)])).status, 200)
check('and the other umpire reads it', score(await live(second)), { A: 7, B: 6 })
check('another device is refused, as on the real one', (await ask(second, `PUT /matches/${view.matchId}/log`, { deviceId: 'd2', events: log })).status, 409)
check('a log that makes no sense is refused', (await put(first, [{ ...point(0), seq: 5 }])).status, 400)
check('and changed nothing', score(await live()), { A: 7, B: 6 })
check('an undo is a shorter log', [(await put(first, log)).status, score(await live())], [200, { A: 7, B: 5 }])
// Ten saves at once: in turn, none lost in another's transaction.
const many = await Promise.all(Array.from({ length: 10 }, (_, i) => put(first, [...log, ...Array.from({ length: i % 4 }, (_, n) => point(n))])))
check('ten at once all answer', many.every((r) => r.status === 200))
check('and the last one stands', score(await live()), { A: 7, B: 6 })
await put(first, log)
await db.query('SELECT 1')
// A savepoint is refused outside a transaction. (now() = statement_timestamp() is not used: the demo's clock ticks in milliseconds, so they can differ.)
const clear = async () => db.query('SAVEPOINT s').then(() => db.query('ROLLBACK').then(() => false), () => true)
check('nothing is left in a transaction', await clear())
await db.query('BEGIN')
await db.query('SELECT 1')
check('and the line can tell when one is', await clear(), false)
await db.query('ROLLBACK')

// The scorekeeper split, between the two.
check('she can be asked to score it', (await ask(first, `PUT /scorekeeping/${view.matchId}`, { umpireId: evening.umpire.people[1].id, deviceId: 'd1' })).status, 200)
check('she is asked', (await get(second, '/scorekeeping/waiting')).matches.map((x) => [x.id, x.state]), [[view.matchId, 'asked']])
check('she starts', (await ask(second, `POST /scorekeeping/${view.matchId}/answer`, { deviceId: 'd2', start: true })).status, 200)
check('he is refused while she scores', (await put(first, [...log, point(0)])).status, 409)

// Courts: the fault the hand-written stand-in had.
const courtOne = async () => (await get(first, '/open-plays/today')).openPlays[0].courts.find((c) => c.court === 1).started
const play = (await get(first, '/open-plays/today')).openPlays[0]
const sid = crypto.randomUUID()
check('court 1 is free', await courtOne(), false)
await ask(first, 'POST /sessions', { id: sid, startsAt: new Date().toISOString(), openPlayId: play.id, court: 1 })
check('started', await courtOne(), true)
await ask(first, `POST /sessions/${sid}/void`, { voided: true, reason: 'test' })
check('voided: free again', await courtOne(), false)
await ask(first, `POST /sessions/${sid}/void`, { voided: false })
await ask(first, `DELETE /sessions/${sid}`)
check('cancelled: free again', await courtOne(), false)

// What is left out, and what is not.
const refused = async (line, body = {}) => { const r = await ask(first, line, body); return r.status === 400 && r.notInDemo === true && r.body.error === 'Not in this demo.' }
check('sign-in and accounts are left out', (await Promise.all(['POST /auth/login', 'POST /auth/register', 'PATCH /auth/me', 'POST /auth/me/password', 'POST /auth/google', 'POST /auth/google/disconnect', 'POST /auth/player/claim'].map((l) => refused(l)))).every(Boolean))
check('however they are spelled', (await Promise.all(['POST /AUTH/login', 'POST /Auth/player/claim', 'PATCH /AUTH/me'].map((l) => refused(l)))).every(Boolean))
check('but who is signed in is still answered', [(await ask(first, 'GET /AUTH/me')).body.umpire.name, (await ask(first, 'GET /auth/me/')).body.umpire.name], ['Benigno Salonga', 'Benigno Salonga'])
const unclaimed = [...m.teamA, ...m.teamB].find((id) => !evening.tables.players.find((p) => p.id === id)?.username)
check('a code is the real one', /^[A-Z0-9-]{6,}$/.test((await get(first, `/players/${unclaimed}/claim-code`)).claimCode))
check('without a sign-in nothing is answered', (await answer({ method: 'GET', url: '/sessions' })).status, 401)
check('nor with a made-up one', (await answer({ method: 'GET', url: '/sessions', token: 'a.b.c' })).status, 401)
check('an address that does not exist', (await ask(first, 'GET /nothing')).status, 404)
check('an id that is not one is the real 400', (await ask(first, 'GET /matches/not-an-id')).status, 400)

// Video: the sample film, a file beside the page (bucket.js), on the match the evening names; filming is left out.
const filmedId = evening.filmed.matchId
const watched = await get(first, `/video/matches/${filmedId}`)
check('the umpire sees the filmed match’s video: the film beside the page, its rallies, three starred', [watched.video.state, new URL(watched.video.url).pathname, watched.video.rallies.length > 10, watched.video.highlights.length, watched.starred.length], ['ready', '/demo/film.mp4', true, 3, 3])
check('the live match has none', (await get(first, `/video/matches/${view.matchId}`)).video, null)
const filmedRow = evening.tables.matches.find((x) => x.id === filmedId)
const inIt = evening.player.people.find((p) => [...filmedRow.team_a, ...filmedRow.team_b].includes(p.id))
const player = await signIn('player', inIt)
const theirs = (await ask(player, `GET /player/matches/${filmedId}/game`)).body
check('and so does the player in it, every point timed, with the highlights and a whole-match download', [new URL(theirs.video.url).pathname, theirs.video.seconds.every((x) => typeof x === 'number'), theirs.video.highlights.length, new URL(theirs.video.downloadUrl).pathname], ['/demo/film.mp4', true, 3, '/demo/film.mp4'])
check('filming is left out, in both apps', (await Promise.all(['POST /video/camera/beat', `POST /video/matches/${filmedId}/claim`, `POST /video/matches/${filmedId}/upload`, `POST /video/matches/${filmedId}/done`,
  'POST /player/video/camera/beat', `POST /player/matches/${view.matchId}/video/claim`, `POST /player/matches/${view.matchId}/video/upload`, `POST /player/matches/${view.matchId}/video/done`].map((l) => refused(l)))).every(Boolean))
check('but whether a camera is on still is answered', (await ask(first, 'GET /video/camera/status')).status, 200)
const { tidyVideos } = await import('../../server/src/video-tidy.js')
const { bucketConfig } = await import('../demo/server/bucket.js')
await inTurn(() => tidyVideos({ query: (...a) => db.query(...a), config: bucketConfig() }))
check('the daily tidy leaves the film', (await get(first, `/video/matches/${filmedId}`)).video?.state, 'ready')

// One that hung inside a transaction does not leave it open for the next.
const hung = inTurn(async () => { await db.query('BEGIN'); await db.query("INSERT INTO players (name) VALUES ('Ghost Row')"); return new Promise(() => {}) }, 200)
check('a hung one answers 504', (await hung).status, 504)
check('the next does not see what it wrote', (await get(first, '/players')).players.some((x) => x.name === 'Ghost Row'), false)
check('and no transaction is open', await clear())

check('signing in as someone who is not in the evening throws', await signIn('umpire', { id: '00000000-0000-4000-8000-000000000999', name: 'Nobody' }).then(() => 'signed in', () => 'refused'), 'refused')

// After it has started, the server has no way out of the page.
const { cutOff } = await import('../demo/server/lock.js')
const scope = { fetch: () => 'sent', XMLHttpRequest: class {}, WebSocket: class {}, EventSource: class {}, importScripts: () => 'loaded' }
cutOff(scope)
const reaches = async (name, ...args) => { try { await (name === 'fetch' || name === 'importScripts' ? scope[name](...args) : new scope[name]('x')); return 'reached' } catch { return 'refused' } }
check('fetch is refused', await reaches('fetch', 'https://example.invalid/'), 'refused')
check('XMLHttpRequest, WebSocket, EventSource and importScripts too', [await reaches('XMLHttpRequest'), await reaches('WebSocket'), await reaches('EventSource'), await reaches('importScripts', 'x.js')], ['refused', 'refused', 'refused', 'refused'])

// The admin demo: the first place's manager and the owner (admin.mjs).
const [manager, owner] = await Promise.all(evening.admin.people.map((person) => signIn('admin', person)))
check('the manager and the owner are signed in', [manager.me.admin.name, manager.me.admin.role, owner.me.admin.name, owner.me.admin.role], ['Rosario Lacuesta', 'manager', 'Estela Mangubat', 'owner'])
const looked = { manager: await get(manager, '/admin/overview'), owner: await get(owner, '/admin/overview') }
check('both have matches worth a look; the one the manager voided says so to her alone', [looked.manager.warnings.length >= 2, looked.manager.warnings.filter((w) => w.voided).map((w) => w.voided.byMe), looked.owner.warnings.filter((w) => w.voided).map((w) => w.voided.byMe)], [true, [true], [false]])
check('only the owner sees the player entered twice', [(looked.manager.duplicates ?? []).length, looked.owner.duplicates.map((d) => [d.a.name, d.b.name].sort())], [0, [['Nestor Pacheco', 'Nestor Pacheko']]])
const facilities = (await get(owner, '/admin/facilities')).facilities
const hub = facilities.find((f) => f.logoUrl)
check('the owner has both facilities; the one with a logo is not the manager’s', [facilities.length, (await ask(manager, `GET /admin/facilities/${hub.id}`)).status], [2, 404])
const logo = await answer({ method: 'GET', url: hub.logoUrl })
const small = await answer({ method: 'GET', url: `${hub.logoUrl}&size=small` })
check('its logo comes as a picture, and smaller for lists', [logo.status, logo.type, String.fromCharCode(...logo.body.slice(1, 4)), small.body.length < logo.body.length], [200, 'image/png', 'PNG', true])
check('an admin’s own account is left out, as signing in is; who they are is not', [(await ask(owner, 'POST /admin/auth/me/password', { proof: {}, newPassword: 'x'.repeat(12) })).notInDemo, (await ask(owner, 'PATCH /admin/auth/me', { name: 'X' })).notInDemo,
  (await answer({ method: 'POST', url: '/admin/auth/login', body: {} })).notInDemo, (await ask(owner, 'POST /admin/auth/me/backup-codes', {})).notInDemo, (await ask(owner, 'GET /admin/auth/me')).status], [true, true, true, true, 200])
check('the filmed match plays the sample film on the admin site too', JSON.stringify(await get(owner, `/admin/matches/${evening.filmed.matchId}`)).includes('/demo/film.mp4'), true)
const twice = looked.owner.duplicates[0]
const [keep, drop] = twice.a.name === 'Nestor Pacheco' ? [twice.a, twice.b] : [twice.b, twice.a]
check('the owner merges them, and the pair is gone', [(await ask(owner, 'POST /admin/overview/merge', { keepId: keep.id, removeId: drop.id, confirmName: drop.name })).status, ((await get(owner, '/admin/overview')).duplicates ?? []).length], [200, 0])

// A request that never answers must not freeze the ones behind it.
const order = []
let running = 0
let together = 0
// The one that never settles is given up on, so it is not counted as running.
const job = (name, work) => async () => { if (name !== 'stuck') running += 1; together = Math.max(together, running); order.push(name); try { return await work() } finally { if (name !== 'stuck') running -= 1 } }
const stuck = inTurn(job('stuck', () => new Promise(() => {})), 50)
const behind = inTurn(job('behind', async () => ({ status: 200, body: {} })), 50)
const broken = inTurn(job('broken', async () => { throw new Error('boom') }), 50)
const after = inTurn(job('after', async () => ({ status: 200, body: { ok: 1 } })), 50)
check('one that never settles answers 504', await stuck, { status: 504, body: { error: 'The demo server took too long.' } })
check('the one queued behind it still answers', (await behind).status, 200)
check('one that throws rejects for its own caller', await broken.then(() => 'answered', (e) => e.message), 'boom')
check('and the next still runs', (await after).body, { ok: 1 })
check('they ran in order, never two at once', [order, together], [['stuck', 'behind', 'broken', 'after'], 1])

say(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
process.exit(0)
