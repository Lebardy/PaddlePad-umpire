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

Object.assign(process.env, { DATABASE_URL: 'postgres://localhost/demo', JWT_SECRET: 'the demo evening maker, never a real secret', PORT: String(PORT), DANGEROUSLY_DISABLE_RATE_LIMITS: '1', ADMIN_ORIGIN: 'http://localhost' })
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
async function match({ sessionId, four, startMinutesAgo, stop = () => false, wanted = (r) => r.state.completed, as = me }) {
  const [a1, a2, b1, b2] = four.map((x) => x.id)
  const m = { id: randomUUID(), sessionId, teamA: [a1, a2], teamB: [b1, b2], stacking: { A: false, B: false }, firstServer: { team: 'A', playerId: a1 }, rightStart: { A: a1, B: b1 }, pointTarget: 11, startedAt: AT - startMinutesAgo * MIN }
  for (let i = 0; i < 2000; i++) {
    const played = rallies(m, stop)
    if (!wanted(played)) continue
    await call('/matches', { method: 'POST', as, body: m })
    await call(`/matches/${m.id}/log`, { method: 'PUT', as, body: { deviceId: 'demo-evening', events: played.events } })
    return m.id
  }
  throw new Error('no such match came up')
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

const evening = {
  at: new Date(AT).toISOString(),
  umpire: { people: umpires.map(({ id, name }) => ({ id, name })), view: { name: 'match', matchId: live, sessionId: tonight } },
  tables: await readTables(db),
}
writeFileSync(new URL('./evening.json', import.meta.url), JSON.stringify(evening))
process.stdout.write(`${Object.entries(evening.tables).map(([name, rows]) => `${name} ${rows.length}`).join(', ')}\n`)
process.exit(0)
