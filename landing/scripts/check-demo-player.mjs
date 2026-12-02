#!/usr/bin/env node
// ============================================================
// The player demo's side of the server, on the sample evening: the two
// players, a match an umpire finishes showing in a player's list, a
// rival's join reaching the other's phone, and Tonight's job.
//
//   node landing/scripts/check-demo-player.mjs
// ============================================================

import '../demo/server/hooks.mjs'
import { readFileSync } from 'node:fs'
import { setClock } from '../demo/clock.js'
import { writeTables } from '../demo/evening/tables.mjs'
import { openDatabase } from '../demo/server/pg.js'
import { currentServerPlayerId, deriveMatchState } from '../../server/src/pickleball.js'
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
// As env.js gives the worker.
Object.assign(process.env, {
  DATABASE_URL: 'postgres://localhost/demo', JWT_SECRET: 'x'.repeat(40), DANGEROUSLY_DISABLE_RATE_LIMITS: '1', ADMIN_ORIGIN: 'http://localhost',
  VAPID_PUBLIC_KEY: `B${'A'.repeat(86)}`, VAPID_PRIVATE_KEY: 'demo', VAPID_SUBJECT: 'mailto:demo@paddlepad.invalid', INTERNAL_API_KEY: 'k'.repeat(64), LEADERBOARD_MIN_PLAYERS: '10',
})
console.log = console.warn = console.error = () => {}
// What the stand-in for web-push sends, as the worker would to the page.
const sent = []
globalThis.postMessage = (message) => sent.push(message)

setClock({ at: Date.parse(evening.at), began: Date.now() })
const maker = await openDatabase()
await maker.exec(read('../../server/schema.sql'))
await writeTables(maker, evening.tables)
const image = await maker.dumpDataDir('gzip')
await maker.close()
const { answer, signIn, start, tonightsJob } = await import('../demo/server/api.js')
const db = await start(image)
const [marisol, teodoro] = await Promise.all(evening.player.people.map((person) => signIn('player', person)))
const [benigno] = await Promise.all(evening.umpire.people.slice(0, 1).map((person) => signIn('umpire', person)))
const ask = async (who, line, body) => { const [method, url] = line.split(' '); return answer({ method, url, body, token: who.token }) }
const get = async (who, url) => (await ask(who, `GET ${url}`)).body

check('both players are signed in', [marisol.me.player.name, teodoro.me.player.name], evening.player.people.map((p) => p.name))
check('each has a sign-in of their own, so the app asks for none', [marisol.me.player.username, teodoro.me.player.username].every(Boolean))
check('the leaderboard is open', (await get(marisol, '/player/me')).leaderboardOpen, true)
check('they are rivals', (await get(marisol, '/player/rivals')).rivals.some((r) => r.name === teodoro.me.player.name))
check('alerts are on here', typeof (await get(marisol, '/player/push/key')).key, 'string')

// What is left out.
const refused = async (who, line) => { const r = await ask(who, line, {}); return r.status === 400 && r.notInDemo === true }
check('signing in, signing up and closing the profile and linking a code are left out', (await Promise.all(['POST /auth/player/login', 'POST /auth/player/register', 'POST /auth/player/credentials', 'DELETE /player/me', 'DELETE /PLAYER/me/', 'POST /player/link'].map((l) => refused(marisol, l)))).every(Boolean))
check('and the ML job’s door, for an app', await refused(marisol, 'POST /internal/ratings'))
check('who is signed in is still answered', (await ask(marisol, 'GET /auth/player/me')).body.player.name, marisol.me.player.name)
check('an umpire’s sign-in is not a player’s', (await ask(benigno, 'GET /player/matches')).status, 403)

// A match an umpire finishes is in the players' lists.
const view = evening.umpire.view
const before = (await get(marisol, '/player/matches')).matches
check('the live match is not in her list yet', before.some((x) => x.id === view.matchId), false)
let m = (await get(benigno, `/matches/${view.matchId}`)).match
check('she is in it', [...m.teamA, ...m.teamB].includes(marisol.me.player.id))
const events = m.events.map((e, seq) => ({ ...e, seq }))
for (let state = deriveMatchState(m); !state.completed; state = deriveMatchState({ ...m, events })) {
  // Her team wins every rally from here.
  const mine = m.teamA.includes(marisol.me.player.id) ? 'A' : 'B'
  const serverId = currentServerPlayerId(state, m)
  const serving = state.servingTeam === mine
  events.push({ id: crypto.randomUUID(), seq: events.length, type: 'rally', at: Date.now(), actingPlayerId: serving ? serverId : (mine === 'A' ? m.teamA : m.teamB)[0], outcome: 'winner', zone: 'open', detail: 'putaway' })
}
check('the umpire saves the last point, which ends it', (await ask(benigno, `PUT /matches/${view.matchId}/log`, { deviceId: 'd1', events, endedEarly: false })).status, 200)
const after = (await get(marisol, '/player/matches')).matches
check('now it is in her list', [after.length - before.length, after.some((x) => x.id === view.matchId)], [1, true])
check('and in her rival’s', (await get(teodoro, '/player/matches')).matches.some((x) => x.id === view.matchId))

// A rival going to open play reaches her phone.
const plays = (await get(teodoro, '/player/open-plays')).openPlays
const later = plays.find((o) => Date.parse(o.startsAt) > Date.parse(evening.at))
check('there is open play still to come tonight', Boolean(later) && new Date(later.startsAt).toISOString(), '2026-12-05T12:30:00.000Z')
check('he joins it', (await ask(teodoro, `POST /player/open-plays/${later.id}/join`, {})).status, 200)
// The api queues the alert after it has answered the join.
for (let i = 0; i < 50 && (await db.query("SELECT count(*)::int AS n FROM open_play_alerts WHERE state = 'waiting'")).rows[0].n === 0; i++) await new Promise((r) => setTimeout(r, 20))
check('an alert waits for her', (await db.query("SELECT count(*)::int AS n FROM open_play_alerts WHERE player_id = $1 AND state = 'waiting'", [marisol.me.player.id])).rows[0].n, 1)
// The api's own one-minute timer (every 5 s in the worker, env.js) does this.
const { sendDueAlerts } = await import('../../server/src/open-play-alerts.js')
const counts = await sendDueAlerts((text, params) => db.query(text, params), new Date())
check('one alert goes', counts.sent, 1)
check('to her phone, naming him', sent.map((s) => [s.alert.endpoint, s.alert.title]), [['https://fcm.googleapis.com/fcm/send/demo-player-0', `${teodoro.me.player.name} is going`]])
check('and opens the place', sent[0]?.alert.url, `/places/${evening.tables.facilities[0].id}`)

// Tonight's job: the prepared result goes in as the ML job would send it.
const runs = async () => (await db.query("SELECT count(*)::int AS n FROM rating_runs WHERE status = 'completed'")).rows[0].n
const was = await runs()
const job = await tonightsJob(evening.tonightJob)
check('Tonight’s job is taken', [job.status, job.body.written], [201, evening.tonightJob.ratings.length])
check('as a new run', await runs(), was + 1)
check('she is still rated after it', (await get(marisol, '/player/standing')).standing.state, 'rated')
const { Pool } = await import('../demo/server/pg.js')
const pool = new Pool()
const order = []
const tx = await pool.connect()
await tx.query('BEGIN')
const outside = pool.query("INSERT INTO facilities (name, area, opening_hours, court_count) VALUES ('Lock Check', 'x', 'x', 1)").then(() => order.push('outside'))
await new Promise((r) => setTimeout(r, 50))
order.push('rollback')
await tx.query('ROLLBACK')
tx.release()
await outside
check('a query from outside a request waits for an open transaction, and is not rolled back with it', [order, (await db.query("SELECT count(*)::int AS n FROM facilities WHERE name = 'Lock Check'")).rows[0].n], [['rollback', 'outside'], 1])
await db.query("DELETE FROM facilities WHERE name = 'Lock Check'")
const { inTurn } = await import('../demo/server/api.js')
const stuck = await inTurn(async () => { const c = await pool.connect(); await c.query('BEGIN'); return new Promise(() => {}) }, 200)
check('a request given up inside a transaction frees the connection', [stuck.status, (await pool.query('SELECT 1 AS one')).rows[0].one], [504, 1])
check('the route takes a second run if asked (the worker asks only once)', [(await tonightsJob(evening.tonightJob)).status, await runs()], [201, was + 2])

say(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
process.exit(0)
