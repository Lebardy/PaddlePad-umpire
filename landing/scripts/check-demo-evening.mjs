#!/usr/bin/env node
// ============================================================
// The sample evening that is committed.
//
//   node landing/scripts/check-demo-evening.mjs
// ============================================================

import { readFileSync } from 'node:fs'
let pass = 0
let fail = 0
function check(label, actual, expected = true) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) pass += 1
  else fail += 1
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n       expected ${JSON.stringify(expected)}\n       got      ${JSON.stringify(actual)}`}`)
}
const text = readFileSync(new URL('../demo/evening/evening.json', import.meta.url), 'utf8')
const { at, umpire, tables } = JSON.parse(text)
check('it starts on the evening of 5 December 2026 in Manila', at, '2026-12-05T10:40:00.000Z')
check('under 2 MB', text.length < 2_000_000)
check('every email address is an example', (text.match(/[\w.]+@[\w.]+/g) ?? []).filter((e) => !e.endsWith('@example.com')), [])
check('no password, sign-in or push key', (tables.umpires ?? []).every((u) => u.password_hash === 'x') && (tables.players ?? []).every((p) => !p.password_hash && !p.google_sub) && !tables.push_subscriptions)
check('never says club', /club/i.test(text), false)
check('two umpires, at one place', [umpire.people.map((p) => p.name), tables.umpires.length, tables.facilities.length], [['Benigno Salonga', 'Cecilia Datu'], 2, 1])
check('it opens on a match that is in it', tables.matches.some((m) => m.id === umpire.view.matchId && m.session_id === umpire.view.sessionId && m.status === 'in_progress'))
check('everyone has played', tables.players.filter((p) => !tables.matches.some((m) => [...m.team_a, ...m.team_b].includes(p.id))).map((p) => p.name), [])
check('nothing happens after it starts', tables.match_events.filter((e) => Date.parse(e.at) > Date.parse(at)).length, 0)
check('no match video yet', tables.match_videos === undefined)

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
