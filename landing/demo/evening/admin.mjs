#!/usr/bin/env node
// ============================================================
// The admin demo's part of the sample evening, added through the real
// admin routes: the system owner, a manager for each facility, a second
// facility with a logo, an umpire invite, a voided match and a player
// entered twice. make.mjs runs addAdmins at its end; run alone, this adds
// it to the committed evening and keeps every row already there.
//
//   DEMO_AT=2026-12-05T18:40:00+08:00 node --import ./landing/demo/evening/clock.mjs \
//     --import ./landing/demo/evening/hooks.mjs landing/demo/evening/admin.mjs
// ============================================================

import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { sessionName } from '../../../server/src/session-name.js'

const DAY = 24 * 60 * 60_000
const dataUrl = (png) => `data:image/png;base64,${png.toString('base64')}`
// rsvg-convert (librsvg) draws the made-up logo on the laptop.
const logo = (size) => execFileSync('rsvg-convert', ['-w', String(size), '-h', String(size), new URL('./logo.svg', import.meta.url).pathname])

/**
 * Adds the admin part. `api(path, { method, body, as })` calls the running api with `as`'s token.
 * `keepOut`: the player demo's people, whose matches stay as they are.
 * Returns the admin demo's people: [the first facility's manager, the owner].
 */
export async function addAdmins({ db, api, at, signAdminToken, signToken, keepOut = [] }) {
  const [place] = (await db.query('SELECT id, name FROM facilities ORDER BY created_at LIMIT 1')).rows
  const { rows: [owner] } = await db.query(
    `INSERT INTO admins (name, email, password_hash, role, last_signed_in_at, created_at) VALUES ('Estela Mangubat', 'estela@example.com', 'x', 'owner', $1, $2) RETURNING id, name`,
    [new Date(at - DAY), new Date(at - 90 * DAY)])
  owner.token = signAdminToken(owner)

  const { facility: hub } = await api('/admin/facilities', { method: 'POST', as: owner, body: { name: 'Bayawak Paddle Hub', area: 'Sibulan', openingHours: '5 AM to 9 PM', courtCount: 3 } })
  await api(`/admin/facilities/${hub.id}/logo`, { method: 'PUT', as: owner, body: { full: dataUrl(logo(512)), small: dataUrl(logo(128)) } })

  const managers = []
  for (const [name, facilityId] of [['Rosario Lacuesta', place.id], ['Arsenio Tolentino', hub.id]]) {
    const { admin } = await api('/admin/admins', { method: 'POST', as: owner, body: { name, email: `${name.split(' ')[0].toLowerCase()}@example.com`, facilityId } })
    // They have set their passwords and signed in since.
    await db.query('DELETE FROM admin_setup_links WHERE admin_id = $1', [admin.id])
    await db.query("UPDATE admins SET password_hash = 'x', last_signed_in_at = $2 WHERE id = $1", [admin.id, new Date(at - 2 * 60 * 60_000)])
    managers.push({ id: admin.id, name, token: signAdminToken({ id: admin.id, name }) })
  }
  const [manager] = managers

  await api('/admin/invites', { method: 'POST', as: manager, body: { note: 'the new Sunday umpire', expiresInDays: 7 } })

  // Two matches the overview flags, scored by the second umpire with nobody from the player demo:
  // one ended early, left for the visitor; one an 11-0 in two minutes, with a player entered twice
  // under a misspelt name (for the owner to merge), already voided by the manager.
  const { rows: [umpire] } = await db.query('SELECT id, name FROM umpires ORDER BY created_at DESC LIMIT 1')
  umpire.token = signToken(umpire)
  const { player: twice } = await api('/players', { method: 'POST', as: umpire, body: { name: 'Nestor Pacheko' } })
  const { rows: others } = await db.query("SELECT id FROM players WHERE NOT id = ANY($1::uuid[]) AND name <> 'Nestor Pacheco' AND id <> $2 ORDER BY name", [keepOut, twice.id])
  const ids = others.map((x) => x.id)
  await flagged({ api, db, at, as: umpire, hoursAgo: 50, four: ids.slice(0, 4), rallies: 6, endedEarly: true })
  const wrong = await flagged({ api, db, at, as: umpire, hoursAgo: 22, four: [twice.id, ...ids.slice(4, 7)], rallies: 11 })
  await api('/admin/overview/void', { method: 'POST', as: manager, body: { matchId: wrong, reason: 'Scored with the wrong players' } })

  // A session opened the afternoon before and never ended, with no match in it: the manager can close it.
  const left = randomUUID()
  const leftAt = new Date(at - 27 * 60 * 60_000)
  await api('/sessions', { method: 'POST', as: umpire, body: { id: left, startsAt: new Date(at).toISOString() } })
  await api(`/sessions/${left}/players`, { method: 'PUT', as: umpire, body: { playerIds: ids.slice(8, 12) } })
  await db.query('UPDATE sessions SET created_at = $2, starts_at = $2, name = $3 WHERE id = $1', [left, leftAt, sessionName({ startsAt: leftAt })])

  // What they did happened over the past weeks, not all just now: each entry, and the rows it made, at its own time.
  const WHEN = { 'facility.created': 60 * DAY, 'facility.logo_changed': 59 * DAY, 'admin.added': [58 * DAY, 40 * DAY], 'invite.created': 3 * DAY, 'match.voided': 20 * 60 * 60_000 }
  const { rows: done } = await db.query('SELECT id, action FROM admin_activity ORDER BY id')
  const added = []
  for (const { id, action } of done) {
    const ago = action === 'admin.added' ? WHEN[action][added.length] : WHEN[action]
    if (ago === undefined) throw new Error(`no time for ${action}`)
    if (action === 'admin.added') added.push(ago)
    await db.query('UPDATE admin_activity SET created_at = $2 WHERE id = $1', [id, new Date(at - ago)])
  }
  const was = (ago) => new Date(at - ago)
  await db.query('UPDATE facilities SET created_at = $2, updated_at = $2 WHERE id = $1', [place.id, was(120 * DAY)])
  await db.query('UPDATE facilities SET created_at = $2, updated_at = $3 WHERE id = $1', [hub.id, was(WHEN['facility.created']), was(WHEN['facility.logo_changed'])])
  await db.query('UPDATE facility_logos SET updated_at = $2 WHERE facility_id = $1', [hub.id, was(WHEN['facility.logo_changed'])])
  for (const [i, m] of managers.entries()) await db.query('UPDATE admins SET created_at = $2 WHERE id = $1', [m.id, was(WHEN['admin.added'][i])])
  await db.query("UPDATE invites SET created_at = $1, expires_at = $1::timestamptz + interval '7 days' WHERE note = 'the new Sunday umpire'", [was(WHEN['invite.created'])])
  await db.query('UPDATE matches SET voided_at = $2 WHERE id = $1', [wrong, was(WHEN['match.voided'])])
  // Everyone joined before their first match: players a day to a few weeks, umpires a month or two.
  await db.query(`UPDATE players p SET created_at = (SELECT min(m.started_at) FROM matches m WHERE p.id = ANY(m.team_a || m.team_b))
    - (1 + abs(hashtext(p.id::text)) % 25) * interval '1 day' WHERE EXISTS (SELECT 1 FROM matches m WHERE p.id = ANY(m.team_a || m.team_b))`)
  await db.query('UPDATE umpires u SET created_at = $1::timestamptz - (75 - 15 * n.i) * interval \'1 day\' FROM (SELECT id, row_number() OVER (ORDER BY created_at) AS i FROM umpires) n WHERE n.id = u.id', [new Date(at)])
  return [manager, owner].map(({ id, name }) => ({ id, name }))
}

// A session with one match, ended, `hoursAgo`: team A wins every rally, 12 s apart. Resolves to the match's id.
async function flagged({ api, db, at, as, hoursAgo, four, rallies, endedEarly = false }) {
  const sessionId = randomUUID()
  const id = randomUUID()
  const startedAt = at - hoursAgo * 60 * 60_000
  await api('/sessions', { method: 'POST', as, body: { id: sessionId, startsAt: new Date(startedAt - 5 * 60_000).toISOString() } })
  await api(`/sessions/${sessionId}/players`, { method: 'PUT', as, body: { playerIds: four } })
  const [a1, a2, b1, b2] = four
  await api('/matches', { method: 'POST', as, body: { id, sessionId, teamA: [a1, a2], teamB: [b1, b2], stacking: { A: false, B: false }, firstServer: { team: 'A', playerId: a1 }, rightStart: { A: a1, B: b1 }, pointTarget: 11, startedAt } })
  const events = Array.from({ length: rallies }, (_, seq) => ({ id: randomUUID(), seq, type: 'rally', at: startedAt + (seq + 1) * 12_000, actingPlayerId: a1, outcome: 'winner', zone: 'open', detail: 'putaway' }))
  const end = startedAt + (rallies + 1) * 12_000
  await api(`/matches/${id}/log`, { method: 'PUT', as, body: { deviceId: 'demo-evening', events, ...(endedEarly && { endedEarly: true, endedEarlyAt: new Date(end).toISOString() }) } })
  await api(`/sessions/${sessionId}/end`, { method: 'POST', as, body: { ended: true } })
  // The api puts a start more than a day back at now; the session starts when its match was opened for.
  const opened = new Date(startedAt - 5 * 60_000)
  await db.query("UPDATE sessions SET created_at = $2, starts_at = $2, name = $3, ended_at = $2::timestamptz + interval '40 minutes' WHERE id = $1", [sessionId, opened, sessionName({ startsAt: opened })])
  return id
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const AT = Date.parse(process.env.DEMO_AT)
  const PORT = 4598
  const file = new URL('./evening.json', import.meta.url)
  const evening = JSON.parse(readFileSync(file, 'utf8'))
  if (evening.tables.admins?.length) throw new Error('the evening already has its admins')
  Object.assign(process.env, { DATABASE_URL: 'postgres://localhost/demo', JWT_SECRET: 'the demo evening maker, never a real secret', PORT: String(PORT), DANGEROUSLY_DISABLE_RATE_LIMITS: '1', ADMIN_ORIGIN: 'http://localhost', INTERNAL_API_KEY: 'the demo evening maker key, never a real one, 40+ chars long' })
  console.log = () => {}
  const { openDatabase } = await import('../server/pg.js')
  const { readTables, writeTables } = await import('./tables.mjs')
  const db = await openDatabase()
  await db.exec(readFileSync(new URL('../../../server/schema.sql', import.meta.url), 'utf8'))
  await writeTables(db, evening.tables)
  await import('../../../server/src/index.js')
  for (let i = 0; i < 100 && !(await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100))
  const { signAdminToken, signToken } = await import('../../../server/src/auth.js')
  const api = async (path, { method = 'GET', body, as }) => {
    const r = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, headers: { authorization: `Bearer ${as.token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    const text = await r.text()
    if (!r.ok) throw new Error(`${method} ${path} -> ${r.status} ${text.slice(0, 300)}`)
    return text ? JSON.parse(text) : null
  }
  const people = await addAdmins({ db, api, at: AT, signAdminToken, signToken, keepOut: evening.player.people.map((x) => x.id) })
  writeFileSync(file, JSON.stringify({ ...evening, admin: { people }, tables: await readTables(db) }))
  process.stdout.write(`admins: ${people.map((x) => x.name).join(', ')}\n`)
  process.exit(0)
}
