#!/usr/bin/env node
// ============================================================
// The player app's "link a code" (POST /player/link in
// server/src/routes/player.js) on a real database: the sample evening,
// with the real api on PGlite as the demos run it. It lives here because
// the server's own database checks need Docker.
//
// The caller's row is deleted, so every column that names it must move
// to the code's player first, or the delete fails or loses it.
//
//   node landing/scripts/check-player-link.mjs
// ============================================================

import '../demo/server/hooks.mjs'
import { readFileSync } from 'node:fs'
import { setClock } from '../demo/clock.js'
import { writeTables } from '../demo/evening/tables.mjs'
import { openDatabase } from '../demo/server/pg.js'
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
console.log = console.warn = console.error = () => {}

setClock({ at: Date.parse(evening.at), began: Date.now() })
const maker = await openDatabase()
await maker.exec(read('../../server/schema.sql'))
await writeTables(maker, evening.tables)
const image = await maker.dumpDataDir('gzip')
await maker.close()
const { inTurn, start } = await import('../demo/server/api.js')
const { serve } = await import('../demo/server/express.js')
const { signPlayerToken } = await import('../../server/src/auth.js')
const db = await start(image)
const one = async (sql, params) => (await db.query(sql, params)).rows[0]

// The caller: a player who started a doubles match on the right, ruled on,
// and filmed. The code's player: one who never shared a match with them.
const caller = await one(`SELECT p.* FROM players p JOIN matches m ON m.right_start_a = p.id OR m.right_start_b = p.id
  WHERE p.password_hash IS NULL AND p.google_sub IS NULL ORDER BY p.name LIMIT 1`)
const source = await one(`SELECT p.* FROM players p WHERE p.id <> $1 AND p.password_hash IS NULL AND p.google_sub IS NULL
  AND NOT EXISTS (SELECT 1 FROM matches m WHERE ($1 = ANY(m.team_a) OR $1 = ANY(m.team_b)) AND (p.id = ANY(m.team_a) OR p.id = ANY(m.team_b)))
  ORDER BY p.name LIMIT 1`, [caller.id])
const callersMatch = await one('SELECT id FROM matches WHERE right_start_a = $1 OR right_start_b = $1 LIMIT 1', [caller.id])
await db.query("UPDATE players SET username = 'link-check', password_hash = 'x', claimed_at = now() WHERE id = $1", [caller.id])
await db.query("UPDATE players SET claim_code = 'LINKCHK1' WHERE id = $1", [source.id])
await db.query(`INSERT INTO match_events (id, match_id, seq, type, payload)
  VALUES (gen_random_uuid(), $1, 100000, 'ruling', jsonb_build_object('was', jsonb_build_object('actingPlayerId', $2::text)))`, [callersMatch.id, caller.id])
await db.query('DELETE FROM match_videos WHERE match_id = $1', [callersMatch.id])
await db.query(`INSERT INTO match_videos (match_id, source, side, player_id, device_id)
  VALUES ($1, 'player', 'A', $2, 'link-check-phone')`, [callersMatch.id, caller.id])

const token = signPlayerToken({ id: caller.id, name: caller.name })
const link = (body) => inTurn(() => serve({ method: 'POST', url: '/player/link', token, body }))
check('the preview is clean', (await link({ code: 'LINKCHK1' })).status, 200)
const done = await link({ code: 'LINKCHK1', confirm: true })
check('linking goes through', done.status, 200)
check('the caller’s row is gone', (await one('SELECT count(*)::int AS n FROM players WHERE id = $1', [caller.id])).n, 0)
const match = await one('SELECT * FROM matches WHERE id = $1', [callersMatch.id])
check('the right-side start moved to the kept player', [match.right_start_a, match.right_start_b].includes(source.id))
check('the ruling names the kept player', (await one(`SELECT payload->'was'->>'actingPlayerId' AS id FROM match_events WHERE match_id = $1 AND seq = 100000`, [callersMatch.id])).id, source.id)
check('the video is still the kept player’s', (await one(`SELECT player_id FROM match_videos WHERE device_id = 'link-check-phone'`)).player_id, source.id)
check('the account moved', (await one('SELECT username FROM players WHERE id = $1', [source.id])).username, 'link-check')

say(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
