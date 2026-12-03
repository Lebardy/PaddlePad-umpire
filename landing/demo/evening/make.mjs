#!/usr/bin/env node
// ============================================================
// Makes the demos' sample evening: the real api, in Node, on an empty
// PGlite, filled with made-up people through its own routes, saved as
// plain rows. Nothing is read from staging or production.
//
//   DEMO_AT=2026-12-05T18:40:00+08:00 node --import ./landing/demo/evening/clock.mjs \
//     --import ./landing/demo/evening/hooks.mjs landing/demo/evening/make.mjs
// ============================================================

import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { openDatabase } from '../server/pg.js'
import { readTables } from './tables.mjs'

const AT = Date.parse(process.env.DEMO_AT)
const PORT = 4599
const API = `http://127.0.0.1:${PORT}`
const MIN = 60_000
const PLACE = 'Sampaguita Pickle Courts'
const UMPIRES = ['Benigno Salonga', 'Cecilia Datu']
const PEOPLE = ['Marisol Vergara', 'Teodoro Abrenica', 'Lourdes Quiambao', 'Nestor Pacheco', 'Corazon Ilagan', 'Wilfredo Sumulong',
  'Rowena Tagle', 'Danilo Escueta', 'Imelda Buenafe', 'Crispin Alonte', 'Belinda Marasigan', 'Ernesto Dimayuga', 'Perla Catacutan',
  'Rodel Manansala', 'Yolanda Pangan', 'Virgilio Sarte', 'Amihan Lacson', 'Gilbert Nuñez', 'Socorro Yumul', 'Fidel Arroyo',
  'Trinidad Macapinlac', 'Honorio Bagtas', 'Ligaya Samonte', 'Orlando Viray']

Object.assign(process.env, { DATABASE_URL: 'postgres://localhost/demo', JWT_SECRET: 'the demo evening maker, never a real secret', PORT: String(PORT), DANGEROUSLY_DISABLE_RATE_LIMITS: '1', ADMIN_ORIGIN: 'http://localhost', INTERNAL_API_KEY: 'the demo evening maker key, never a real one, 40+ chars long' })
console.log = () => {}
const db = await openDatabase()
await import('../../../server/src/index.js')
for (let i = 0; i < 100; i++) {
  if (await fetch(`${API}/health`).then((r) => r.ok, () => false)) break
  await new Promise((r) => setTimeout(r, 100))
}
const { signToken } = await import('../../../server/src/auth.js')
const { deriveMatchState, currentServerPlayerId } = await import('../../../server/src/pickleball.js')
const { RALLY_ENDINGS } = await import('../../../server/src/rally-endings.js')

// Same evening every time apart from ids.
let seed = 20261205
const random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const chance = (p) => random() < p
const pick = (list) => list[Math.floor(random() * list.length)]
const ending = (key) => RALLY_ENDINGS.find((e) => e.key === key)

const { rows: [place] } = await db.query(
  `INSERT INTO facilities (name, area, opening_hours, court_count) VALUES ($1, 'Dumaguete City', '6 AM to 10 PM', 4) RETURNING id`, [PLACE])
const umpires = []
for (const name of UMPIRES) {
  const { rows: [u] } = await db.query(
    `INSERT INTO umpires (email, name, password_hash, facility_id, google_email) VALUES ($1, $2, 'x', $3, $1) RETURNING id, name`,
    [`${name.split(' ')[0].toLowerCase()}@example.com`, name, place.id])
  umpires.push({ ...u, token: signToken(u) })
}
const [me, other] = umpires
const { rows: [play] } = await db.query(
  `INSERT INTO open_plays (facility_id, starts_at, ends_at, courts, spots, umpire, court_numbers) VALUES ($1, $2, $3, 3, 24, true, '{1,2,3}') RETURNING id`,
  [place.id, new Date(AT - 40 * MIN), new Date(AT + 140 * MIN)])
await db.query('INSERT INTO open_play_courts (open_play_id, court, umpire_id) VALUES ($1, 2, $2)', [play.id, me.id])
// More to join: tonight 8:30 to 10, Sunday 10 AM to 1 PM (the admin form starts tomorrow at 6 to 9 AM), Wednesday 6 to 9 PM (minutes from now, minutes long).
for (const [from, long, courts] of [[110, 90, 2], [15 * 60 + 20, 180, 4], [4 * 24 * 60 - 40, 180, 3]]) {
  await db.query('INSERT INTO open_plays (facility_id, starts_at, ends_at, courts, spots, umpire, court_numbers) VALUES ($1, $2, $3, $4, $5, false, $6)',
    [place.id, new Date(AT + from * MIN), new Date(AT + (from + long) * MIN), courts, courts * 8, Array.from({ length: courts }, (_, i) => i + 1)])
}

const call = async (path, { method = 'GET', body, as = me } = {}) => {
  const r = await fetch(API + path, { method, headers: { authorization: `Bearer ${as.token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
  const text = await r.text()
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}
const p = []
for (const name of PEOPLE) p.push((await call('/players', { method: 'POST', body: { name } })).player)

async function session({ minutesAgo, court = null, roster, as = me, ended = false }) {
  const id = randomUUID()
  const startsAt = new Date(AT - minutesAgo * MIN).toISOString()
  await call('/sessions', { method: 'POST', as, body: { id, startsAt, ...(court && { openPlayId: play.id, court }) } })
  await call(`/sessions/${id}/players`, { method: 'PUT', as, body: { playerIds: roster.map((x) => x.id) } })
  if (ended) await call(`/sessions/${id}/end`, { method: 'POST', as, body: { ended: true } })
  await db.query('UPDATE sessions SET created_at = $2, ended_at = CASE WHEN ended_at IS NULL THEN NULL ELSE $2::timestamptz + interval \'2 hours\' END WHERE id = $1', [id, startsAt])
  return id
}

const WON = ['dink_winner', 'dink_winner', 'putaway', 'putaway', 'passing', 'drop_winner', 'lob']
const LOST = ['out', 'out', 'net', 'net', 'dink_error', 'dink_error', 'kitchen']
function rallies(match, stop) {
  const events = []
  let state = deriveMatchState({ ...match, events })
  let at = match.startedAt
  for (let i = 0; i < 300 && !state.completed && !stop(state.score, events); i++) {
    const serverId = currentServerPlayerId(state, match)
    at += 18_000 + Math.round(random() * 17_000)
    const e = ending(chance(0.04) ? 'ace' : chance(0.05) ? 'service' : chance(0.48) ? pick(WON) : pick(LOST))
    const servers = match.teamA.includes(serverId) ? match.teamA : match.teamB
    let thirdShotId
    if (!e.by && chance(0.55)) {
      thirdShotId = randomUUID()
      const shotType = chance(0.7) ? 'drop' : 'drive'
      events.push({ id: thirdShotId, type: 'thirdShot', at: at - 6_000, playerId: pick(servers), shotType, success: shotType === 'drop' ? chance(0.6) : null })
    }
    events.push({ id: randomUUID(), type: 'rally', at, actingPlayerId: e.by === 'server' ? serverId : pick([...match.teamA, ...match.teamB]), outcome: e.outcome, zone: e.zone, detail: e.key, ...(thirdShotId && { thirdShotId }) })
    state = deriveMatchState({ ...match, events })
  }
  return { events: events.map((e, seq) => ({ ...e, seq })), state, endedAt: at }
}
const made = new Map()
async function match({ sessionId, four, startMinutesAgo, stop = () => false, wanted = (r) => r.state.completed, as = me }) {
  const [a1, a2, b1, b2] = four.map((x) => x.id)
  const m = { id: randomUUID(), sessionId, teamA: [a1, a2], teamB: [b1, b2], stacking: { A: false, B: false }, firstServer: { team: 'A', playerId: a1 }, rightStart: { A: a1, B: b1 }, pointTarget: 11, startedAt: AT - startMinutesAgo * MIN }
  for (let i = 0; i < 2000; i++) {
    const played = rallies(m, stop)
    if (!wanted(played)) continue
    await call('/matches', { method: 'POST', as, body: m })
    await call(`/matches/${m.id}/log`, { method: 'PUT', as, body: { deviceId: 'demo-evening', events: played.events } })
    made.set(m.id, { m, events: played.events, as })
    return m.id
  }
  throw new Error('no such match came up')
}


// The real ML job: once as last night's run, and once more as Tonight's job, kept, not sent.
const ML = new URL('../../../ml/', import.meta.url).pathname
// ml/.venv is not in git: in a worktree, DEMO_ML_PYTHON names the main folder's.
const PYTHON = process.env.DEMO_ML_PYTHON ?? `${ML}.venv/bin/python`
// Not execFileSync: the api answering the job runs in this same process.
const job = async (publish) => {
  const { stdout } = await promisify(execFile)(PYTHON, ['-c', `import json, run; r = run.run(publish=${publish ? 'True' : 'False'}); print("@@" + json.dumps(r, default=str))`], {
    cwd: ML, env: { ...process.env, PADDLEPAD_API_URL: API }, encoding: 'utf8', maxBuffer: 64 << 20,
  })
  return JSON.parse(stdout.split('@@').at(-1))
}

// Three weeks of nights, so everyone has a history; then tonight.
for (let night = 1; night <= 8; night++) {
  const minutesAgo = (night * 2.5 * 24 + 1) * 60
  const roster = [...p].sort(() => random() - 0.5).slice(0, 12)
  const id = await session({ minutesAgo: Math.min(minutesAgo, 23 * 60), roster, ended: true })
  await db.query('UPDATE sessions SET created_at = $2, starts_at = $2, ended_at = $2::timestamptz + interval \'2 hours\', name = $3 WHERE id = $1',
    [id, new Date(AT - minutesAgo * MIN), (await import('../../../server/src/session-name.js')).sessionName({ startsAt: new Date(AT - minutesAgo * MIN) })])
  for (let i = 0; i < 6; i++) await match({ sessionId: id, four: [...roster].sort(() => random() - 0.5).slice(0, 4), startMinutesAgo: minutesAgo - 20 * (i + 1) })
}
const lastNight = await job(true)
if (lastNight.status !== 'completed') throw new Error(`the ML job did not publish: ${JSON.stringify(lastNight).slice(0, 300)}`)
await db.query('UPDATE rating_runs SET computed_at = $1 WHERE id = $2', [new Date(AT - 16.5 * 60 * MIN), lastNight.run.id])
const beside = await session({ minutesAgo: 36, court: 3, roster: p.slice(14, 22), as: other })
await match({ sessionId: beside, four: p.slice(14, 18), startMinutesAgo: 30, as: other })
const tonight = await session({ minutesAgo: 38, court: 2, roster: p.slice(0, 10) })
await match({ sessionId: tonight, four: p.slice(4, 8), startMinutesAgo: 34 })
const live = await match({
  sessionId: tonight, four: p.slice(0, 4), startMinutesAgo: 13,
  stop: (score, events) => score.A === 7 && score.B === 5 && events.at(-1)?.type === 'rally',
  wanted: (r) => r.state.score.A === 7 && r.state.score.B === 5 && r.state.servingTeam === 'B' && !r.state.completed && r.endedAt < AT - 10_000 && r.endedAt > AT - 120_000,
})
// Nobody's device holds it, so the demo scores it without asking to take over.
await db.query('UPDATE matches SET scoring_device = NULL, scoring_claimed_at = NULL')

// The player demo's two: the first in tonight's live match, and the one of her rivals also in it.
// With a sign-in of their own, as anyone using the app has, and alerts on (boot.js gives each this endpoint).
const { signPlayerToken } = await import('../../../server/src/auth.js')
const { rivals } = await call('/player/rivals', { as: { token: signPlayerToken(p[0]) } })
const rival = p.slice(1, 4).find((x) => rivals.some((r) => r.name === x.name))
if (!rival) throw new Error('nobody in the live match is her rival')
const players = [p[0], rival]
for (const [i, x] of players.entries()) {
  await db.query("UPDATE players SET username = $2, password_hash = 'x', claimed_at = $3, claim_code = NULL WHERE id = $1", [x.id, x.name.split(' ')[0].toLowerCase(), new Date(AT - 20 * 24 * 60 * MIN)])
  await db.query('INSERT INTO push_subscriptions (endpoint, player_id, p256dh, auth) VALUES ($1, $2, $3, $4)', [`https://fcm.googleapis.com/fcm/send/demo-player-${i}`, x.id, `B${'A'.repeat(86)}`, 'A'.repeat(22)])
}
// The sample film: the latest finished match of the player demo's two that Benigno scored, filmed by the place's
// camera (film.mjs draws it), with three of its rallies starred. Video is on at the place, as at one that films.
await db.query('UPDATE facilities SET films_matches = true WHERE id = $1', [place.id])
const { m: filmed, events: log } = [...made.values()].filter(({ m, as }) => as === me && [...m.teamA, ...m.teamB].some((id) => players.some((x) => x.id === id)))
  .sort((x, y) => y.m.startedAt - x.m.startedAt).find(({ m, events }) => deriveMatchState({ ...m, events }).completed)
const firstFrameAt = filmed.startedAt - 5_000
const taps = log.filter((e) => e.type === 'rally')
const surnames = (team) => team.map((id) => p.find((x) => x.id === id).name.split(' ').at(-1)).join(' · ')
const film = await (await import('./film.mjs')).makeFilm({
  rallies: taps.map((e, i) => {
    const end = (e.at - firstFrameAt) / 1000
    const gap = end - (i === 0 ? 5 : (taps[i - 1].at - firstFrameAt) / 1000)
    random() // no longer sets the length; kept so the rest of the evening is drawn as before
    return { end, length: gap - 3, by: filmed.teamA.includes(e.actingPlayerId) ? 'A' : 'B', miss: e.outcome === 'winner' ? null : e.detail === 'out' ? 'out' : 'net' }
  }),
  score: [{ from: 0, text: '0 – 0' }, ...taps.map((e) => {
    const { score } = deriveMatchState({ ...filmed, events: log.slice(0, log.indexOf(e) + 1) })
    return { from: (e.at - firstFrameAt) / 1000 + 1, text: `${score.A} – ${score.B}` }
  })],
  names: { A: surnames(filmed.teamA), B: surnames(filmed.teamB) },
  seconds: (taps.at(-1).at - firstFrameAt) / 1000 + 6,
  out: new URL('./film.mp4', import.meta.url).pathname,
})
await db.query(`INSERT INTO match_videos (match_id, source, umpire_id, device_id, state, file_key, bytes, width, height, duration_ms, first_frame_at, seen_at, created_at, ready_at)
  VALUES ($1, 'facility', $2, 'court-1-camera', 'ready', 'film.mp4', $3, $4, $5, $6, $7, $8, $8, $8)`,
[filmed.id, me.id, film.bytes, film.width, film.height, film.durationMs, new Date(firstFrameAt), new Date(taps.at(-1).at + 60_000)])
const starred = taps.filter((e) => e.outcome === 'winner' && ['putaway', 'passing', 'lob', 'drop_winner'].includes(e.detail)).slice(0, 3)
await db.query('UPDATE matches SET highlights = $2::uuid[] WHERE id = $1', [filmed.id, starred.map((e) => e.id)])

const tonightJob = await job(false)
if (tonightJob.status !== 'dry-run') throw new Error(`Tonight's job did not run: ${JSON.stringify(tonightJob).slice(0, 300)}`)
// The admin demo's part, after Tonight's job as it was first added (admin.mjs).
const { addAdmins } = await import('./admin.mjs')
const { signAdminToken } = await import('../../../server/src/auth.js')
const admins = await addAdmins({ db, api: call, at: AT, signAdminToken, signToken, keepOut: players.map((x) => x.id) })
const evening = {
  tonightJob: tonightJob.payload,
  at: new Date(AT).toISOString(),
  player: { people: players.map(({ id, name }) => ({ id, name })) },
  umpire: { people: umpires.map(({ id, name }) => ({ id, name })), view: { name: 'match', matchId: live, sessionId: tonight } },
  filmed: { matchId: filmed.id, sessionId: filmed.sessionId },
  admin: { people: admins },
  tables: await readTables(db),
}
writeFileSync(new URL('./evening.json', import.meta.url), JSON.stringify(evening))
process.stdout.write(`${Object.entries(evening.tables).map(([name, rows]) => `${name} ${rows.length}`).join(', ')}\n`)
process.exit(0)
