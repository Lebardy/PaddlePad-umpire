#!/usr/bin/env node
// ============================================================
// The demo server's stand-in for `pg`: the types and counts the real one
// gives, which server/src relies on.
//
//   node landing/scripts/check-demo-pg.mjs
// ============================================================

import { Pool, openDatabase } from '../demo/server/pg.js'

let pass = 0
let fail = 0
function check(label, actual, expected = true) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) pass += 1
  else fail += 1
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${ok ? '' : `\n       expected ${JSON.stringify(expected)}\n       got      ${JSON.stringify(actual)}`}`)
}

await openDatabase()
const pool = new Pool()
const one = async (sql, params) => Object.values((await pool.query(sql, params)).rows[0])[0]

check('a count is text, as pg gives it', await one('SELECT count(*) FROM generate_series(1, 3)'), '3')
check('so is a big number and an exact one', [await one('SELECT 9007199254740993::bigint'), await one('SELECT 1.50::numeric')], ['9007199254740993', '1.50'])
check('whole and floating numbers are numbers', [await one('SELECT 3::int'), await one('SELECT 1.5::float8')], [3, 1.5])
check('a moment is a Date', (await one("SELECT '2026-12-05T10:40:00Z'::timestamptz")) instanceof Date)
const day = await one("SELECT '2026-12-05'::date")
check('a day is local midnight', [day.getFullYear(), day.getMonth(), day.getDate(), day.getHours()], [2026, 11, 5, 0])
check('lists, JSON, yes and no, nothing', [await one("SELECT '{1,2}'::int[]"), await one(`SELECT '{"a":[1]}'::jsonb`), await one('SELECT true'), await one('SELECT null')], [[1, 2], { a: [1] }, true, null])
check('ids in a list', await one("SELECT ARRAY['00000000-0000-4000-8000-000000000001'::uuid]"), ['00000000-0000-4000-8000-000000000001'])
check('bytes', [...await one("SELECT '\\x0102ff'::bytea")], [1, 2, 255])
check('given back in: list, Date, JSON text, nothing, undefined', [
  await one('SELECT $1::uuid[]', [['00000000-0000-4000-8000-000000000001']]), (await one('SELECT $1::timestamptz', [new Date(0)])).getTime(), await one('SELECT $1::jsonb', ['{"a":1}']), await one('SELECT $1::text', [null]), await one('SELECT $1::text', [undefined]),
], [['00000000-0000-4000-8000-000000000001'], 0, { a: 1 }, null, null])
await pool.query('CREATE TABLE t (id int PRIMARY KEY, b bytea); INSERT INTO t (id) VALUES (1), (2);')
check('several statements run', (await pool.query('SELECT id FROM t ORDER BY id')).rows, [{ id: 1 }, { id: 2 }])
check('counts: read, none, change, insert with nothing to do', [
  (await pool.query('SELECT * FROM t')).rowCount, (await pool.query('SELECT * FROM t WHERE id = 9')).rowCount, (await pool.query('UPDATE t SET id = id')).rowCount,
  (await pool.query('INSERT INTO t VALUES (1) ON CONFLICT DO NOTHING')).rowCount, (await pool.query('DELETE FROM t WHERE id = $1 RETURNING id', [2])).rowCount,
], [2, 0, 2, 0, 1])
await pool.query('INSERT INTO t VALUES (3, $1)', [Uint8Array.of(1, 2)])
check('bytes go in', [...await one('SELECT b FROM t WHERE id = 3')], [1, 2])
check('a broken rule says which, by pg’s code', await pool.query('INSERT INTO t VALUES (1)').catch((e) => e.code), '23505')
const client = await pool.connect()
await client.query('BEGIN')
await client.query('DELETE FROM t')
await client.query('ROLLBACK')
client.release()
check('a transaction can be taken back', (await pool.query('SELECT * FROM t')).rowCount, 2)
check('comments with a semicolon are one statement', (await pool.query('-- one; two\nSELECT 1 AS x')).rows, [{ x: 1 }])

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
process.exit(0)
