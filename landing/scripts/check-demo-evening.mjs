#!/usr/bin/env node
// ============================================================
// The sample evening that is committed.
//
//   node landing/scripts/check-demo-evening.mjs
// ============================================================

import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { openDatabase } from '../demo/server/pg.js'
import { readTables, writeTables } from '../demo/evening/tables.mjs'
let pass = 0
let fail = 0
function check(label, actual, expected = true) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) pass += 1
  else fail += 1
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n       expected ${JSON.stringify(expected)}\n       got      ${JSON.stringify(actual)}`}`)
}
const text = readFileSync(new URL('../demo/evening/evening.json', import.meta.url), 'utf8')
const { at, umpire, player, tonightJob, filmed: shown, tables } = JSON.parse(text)
check('it starts on the evening of 5 December 2026 in Manila', at, '2026-12-05T10:40:00.000Z')
check('under 2 MB', text.length < 2_000_000)
check('every email address is an example', (text.match(/[\w.]+@[\w.]+/g) ?? []).filter((e) => !e.endsWith('@example.com')), [])
check('no password, sign-in or push key', (tables.umpires ?? []).every((u) => u.password_hash === 'x') && (tables.admins ?? []).every((a) => a.password_hash === 'x' && !a.google_sub) && (tables.players ?? []).every((p) => [null, 'x'].includes(p.password_hash ?? null) && !p.google_sub)
  && (tables.push_subscriptions ?? []).every((s, i) => s.endpoint === `https://fcm.googleapis.com/fcm/send/demo-player-${i}` && s.p256dh === `B${'A'.repeat(86)}` && s.auth === 'A'.repeat(22)))
check('exactly the two players have alerts on, and a sign-in only (no claim code)', [(tables.push_subscriptions ?? []).length, tables.players.filter((p) => p.username).every((p) => p.claim_code === null)], [2, true])
check('the player demo’s two have a sign-in, and only they', tables.players.filter((p) => p.username).map((p) => p.id).sort(), player.people.map((p) => p.id).sort())
check('last night’s rating run is in, and Tonight’s job is ready', [tables.rating_runs?.length, tonightJob?.status, tonightJob?.ratings.length > 0, tables.player_ratings?.length === tonightJob?.ratings.length], [1, 'completed', true, true])
check('open play still to come tonight and this week', tables.open_plays.filter((o) => Date.parse(o.starts_at) > Date.parse(at)).length, 3)
check('never says club', /club/i.test(text), false)
const place = tables.facilities.find((f) => f.name === 'Sampaguita Pickle Courts')
check('two umpires, both at the first place', [umpire.people.map((p) => p.name), tables.umpires.length, tables.umpires.every((u) => u.facility_id === place.id)], [['Benigno Salonga', 'Cecilia Datu'], 2, true])
check('it opens on a match that is in it', tables.matches.some((m) => m.id === umpire.view.matchId && m.session_id === umpire.view.sessionId && m.status === 'in_progress'))
check('everyone has played', tables.players.filter((p) => !tables.matches.some((m) => [...m.team_a, ...m.team_b].includes(p.id))).map((p) => p.name), [])
check('nothing happens after it starts', tables.match_events.filter((e) => Date.parse(e.at) > Date.parse(at)).length, 0)

// The sample film (film.mjs): one, the place's, on a finished match of the player demo's two that Benigno scored.
const film = readFileSync(new URL('../demo/evening/film.mp4', import.meta.url))
const [video] = tables.match_videos
const filmed = tables.matches.find((m) => m.id === video.match_id)
check('one film, the place’s, ready, under its file’s name', [tables.match_videos.length, video.source, video.side, video.state, video.file_key], [1, 'facility', null, 'ready', 'film.mp4'])
check('on a finished match of the player demo’s two, scored by Benigno, that the evening names', [filmed.status, filmed.recorded_by === tables.umpires.find((u) => u.name === 'Benigno Salonga').id,
  [...filmed.team_a, ...filmed.team_b].some((id) => player.people.some((p) => p.id === id)), shown.matchId === filmed.id && shown.sessionId === filmed.session_id], ['completed', true, true, true])
check('the place films its matches', place.films_matches, true)
// Its header ('moov') first: a browser can jump in it, and the player app can cut highlights from it.
check('the file is the one the row describes, under 10 MB, header first', [video.bytes === film.length, film.length < 10_000_000, film.toString('latin1', 4, 8), film.toString('latin1', film.readUInt32BE(0) + 4, film.readUInt32BE(0) + 8)], [true, true, 'ftyp', 'moov'])
const taps = tables.match_events.filter((e) => e.match_id === filmed.id && e.type === 'rally').map((e) => Date.parse(e.at))
check('it starts before the first rally and ends after the last', [Date.parse(video.first_frame_at) < Math.min(...taps), Date.parse(video.first_frame_at) + video.duration_ms > Math.max(...taps)], [true, true])
// A rally fills the time to the one before it, so the ball is moving when a point is jumped to: no still stretch of 5 s inside the match.
const frozen = spawnSync('ffmpeg', ['-v', 'info', '-i', new URL('../demo/evening/film.mp4', import.meta.url).pathname, '-vf', 'freezedetect=n=-60dB:d=5', '-an', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
check('the ball keeps moving: a still stretch of 5 s or more only before the first rally and after the last', [...frozen.matchAll(/freeze_start: ([\d.]+)/g)].map((m) => Number(m[1])).filter((t) => t > 5 && t < video.duration_ms / 1000 - 6), [])
// The admin demo's part (admin.mjs).
{
  const { admin } = JSON.parse(text)
  const hub = tables.facilities.find((f) => f.id !== place.id)
  const role = (p) => { const row = tables.admins.find((x) => x.id === p.id); return [p.name, row.role, row.facility_id === place.id, row.password_hash, row.google_sub ?? null] }
  check('the admin demo’s two: the owner, then the first place’s manager; no real sign-in', admin.people.map(role), [['Estela Mangubat', 'owner', false, 'x', null], ['Rosario Lacuesta', 'manager', true, 'x', null]])
  check('a second facility with a logo and its own manager; the first has no logo', [tables.facilities.length, tables.facility_logos.map((l) => l.facility_id === hub.id), tables.admins.filter((a) => a.facility_id === hub.id).length], [2, [true], 1])
  check('no setup link waits', (tables.admin_setup_links ?? []).length, 0)
  check('an invite waits at the first place', tables.invites.filter((i) => !i.used_at && Date.parse(i.expires_at) > Date.parse(at)).length, 1)
  const voided = tables.matches.filter((m) => m.voided_by_admin)
  check('one flagged match voided by the manager, of nobody in the player demo, after it was played', [voided.length, voided[0]?.voided_by_admin === admin.people[1].id,
    [...voided[0].team_a, ...voided[0].team_b].some((id) => player.people.some((p) => p.id === id)), Date.parse(voided[0].voided_at) > Date.parse(voided[0].ended_at)], [1, true, false, true])
  check('a player entered twice, under a misspelt name, never in a match together', [tables.players.filter((p) => /^Nestor Pache[ck]o$/.test(p.name)).length,
    tables.matches.some((m) => ['Nestor Pacheco', 'Nestor Pacheko'].every((n) => [...m.team_a, ...m.team_b].includes(tables.players.find((p) => p.name === n).id)))], [2, false])
  const done = [...tables.admin_activity].sort((x, y) => Number(x.id) - Number(y.id)).map((a) => Date.parse(a.created_at))
  check('what the admins did happened before the evening, in the order it was done', done.every((t, i) => t < Date.parse(at) && (i === 0 || t > done[i - 1])))
}
// What the admin demo's manager and owner find in the evening's sessions, people and open plays.
{
  const { sessionName } = await import('../../server/src/session-name.js')
  const { leftOpenReason } = await import('../../server/src/overview-rules.js')
  const now = Date.parse(at)
  const sessions = tables.sessions
  check('every session is named for its own start, and none ends before it starts', sessions.filter((s) => s.name !== sessionName({ startsAt: s.starts_at, court: s.court }) || (s.ended_at && Date.parse(s.starts_at) > Date.parse(s.ended_at))).map((s) => s.name), [])
  const open = sessions.filter((s) => !s.ended_at && !s.voided_at)
  const lastActive = (s) => Math.max(Date.parse(s.created_at), ...tables.matches.filter((m) => m.session_id === s.id && !m.voided_at).flatMap((m) => [Date.parse(m.started_at), m.ended_at ? Date.parse(m.ended_at) : 0]))
  const left = open.filter((s) => leftOpenReason({ openedAt: s.created_at, lastActivityAt: lastActive(s) }, now))
  check('one session at the first place was opened on an earlier day and never ended, so the manager can close it', [left.length, left[0]?.facility_id === place.id, Date.parse(left[0]?.created_at) < now - 24 * 60 * 60_000], [1, true, true])
  const first = (ids, rows, when) => Math.min(...rows.filter((r) => ids(r)).map(when))
  check('every player joined before their first match', tables.players.filter((x) => !(Date.parse(x.created_at) < first((m) => [...m.team_a, ...m.team_b].includes(x.id), tables.matches, (m) => Date.parse(m.started_at)))).map((x) => x.name), [])
  check('every umpire joined before their first session', tables.umpires.filter((u) => !(Date.parse(u.created_at) < first((s) => s.created_by === u.id, sessions, (s) => Date.parse(s.created_at)))).map((u) => u.name), [])
  // The admin form's day is tomorrow in Manila, 6 to 9 AM, on every court.
  const day = new Date(now + 8 * 60 * 60_000 + 24 * 60 * 60_000).toISOString().slice(0, 10)
  const [from, to] = [Date.parse(`${day}T06:00:00+08:00`), Date.parse(`${day}T09:00:00+08:00`)]
  check('no open play at the first place runs into tomorrow 6 to 9 AM, where the admin form starts', tables.open_plays.filter((o) => o.facility_id === place.id && Date.parse(o.starts_at) < to && from < Date.parse(o.ends_at)).length, 0)
}
check('three of its rallies are starred', [filmed.highlights.length, filmed.highlights.every((id) => tables.match_events.some((e) => e.id === id && e.match_id === filmed.id && e.type === 'rally'))], [3, true])

// Rows go into a database and come back as they were, identity columns too.
const schema = readFileSync(new URL('../../server/schema.sql', import.meta.url), 'utf8')
const ids = { admin: '00000000-0000-4000-8000-0000000000a1', a: '00000000-0000-4000-8000-0000000000b1', b: '00000000-0000-4000-8000-0000000000b2', fac: '00000000-0000-4000-8000-0000000000f1' }
const probe = 'CREATE TABLE demo_probe (id int PRIMARY KEY, bits bytea, nums int[], at timestamptz)'
const empty = await openDatabase()
await empty.exec(schema)
await empty.exec(probe)
await empty.exec(`INSERT INTO admins (id, name, email) VALUES ('${ids.admin}', 'Admin Example', 'admin@example.com');
  INSERT INTO players (id, name) VALUES ('${ids.a}', 'Aa Example'), ('${ids.b}', 'Bb Example');
  INSERT INTO admin_activity (admin_id, action, summary) VALUES ('${ids.admin}', 'test', 'one'), (NULL, 'test', 'two');
  INSERT INTO dismissed_warnings (kind, player_a, player_b) VALUES ('players', '${ids.a}', '${ids.b}');
  INSERT INTO demo_probe VALUES (1, '\\x00ff10', '{1,NULL,3}', '2026-12-05T10:40:00.123456Z')`)
const before = await readTables(empty)
await empty.close()
const copy = await openDatabase()
await copy.exec(schema)
await copy.exec(probe)
await writeTables(copy, before)
check('rows come back equal, identity ones too', await readTables(copy), before)
check('bytes, a list with a gap and microseconds are among them', [before.demo_probe[0].bits, before.demo_probe[0].nums, before.demo_probe[0].at], ['\\x00ff10', [1, null, 3], '2026-12-05T10:40:00.123456+00:00'])
const next = async (table) => (await copy.query(`INSERT INTO ${table} (${table === 'admin_activity' ? "action, summary) VALUES ('t', 'three')" : `kind, match_id, reason) VALUES ('match', NULL, NULL)`} RETURNING id`)).rows[0].id
check('the next id is the highest plus one', await next('admin_activity'), '3')
await copy.close()
const bare = await openDatabase()
await bare.exec(schema)
await writeTables(bare, { admin_activity: [], players: [] })
check('an empty identity table starts at 1', (await bare.query("INSERT INTO admin_activity (action, summary) VALUES ('t', 'x') RETURNING id")).rows[0].id, '1')
await writeTables(bare, { admin_activity: [{ id: 1, action: 't', summary: 'one' }, { id: 2, action: 'u', summary: 'two', admin_id: ids.admin }] })
check('rows may have different columns: each keeps its own, and what no row has takes its default', (await bare.query('SELECT admin_id FROM admin_activity ORDER BY id')).rows.map((r) => r.admin_id), [null, ids.admin])
await bare.close()

// The player demo shows no level before tonight's job: the app names levels only when the latest run's levels are all filled (levelLookup).
const { levelLookup } = await import('../../server/src/open-play-store.js')
const evening = await openDatabase()
await evening.exec(schema)
await writeTables(evening, tables)
const { levelOf } = await levelLookup((...a) => evening.query(...a))
check('last night’s run gives the player demo’s people no level yet', player.people.map((p) => levelOf(p.id)), player.people.map(() => null))
await evening.close()

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
